/**
 * The made-up room, furnished: a flat in late afternoon, in place of the
 * painted room the session draws on a computer (`?tracking=preview`) and in
 * VR on a headset with no AR of its own. Its floor, walls and table stand
 * where the painted one's do (`sdk/src/session/preview/room.ts`), so hit
 * tests and surfaces are the same; only what is seen is another.
 *
 * Its light was worked out beforehand and comes with its shapes in one file
 * (`assets/models/made_up_room-1.bin`, made by `tools/made-up-room/`): a
 * picture's colour times that light, and a little of the room in what shines.
 * Nothing is lit, nor any shadow cast, as it is drawn: a headset draws it
 * twice a frame, beside the page's own scene.
 *
 *   const room = await MadeUpRoom.load(url);           // on the start screen
 *   const painter = await room.ready(gl);              // uploaded and compiled there too
 *   if (painter.pace() < 20) furnishMadeUpRoom((gl) => room.painter(gl));
 */

/** What lies nearer or further than this is not drawn (m). */
const NEAR = 0.05;
const FAR = 30;
const EXPOSURE = 0.8;
/** On a computer, a picture of the room may take this long (ms); it is drawn coarser where it would take longer, down to this share of its size. */
const LONGEST = 10;
const COARSEST = 0.5;
/** The room's box, and where its look in what shines was taken from. */
const BOX = [[-3, -1.5, -4.5], [3, 1.1, 1.5]];
const MIDDLE = [0.3, -0.35, -1.9];
/** The view from the window: how high it reaches, and how far down (degrees), over the 180 degrees round -X. */
const VIEW = [50, -25];

const VERTEX = `#version 300 es
layout(location = 0) in vec3 corner;
layout(location = 1) in vec3 facing;
layout(location = 2) in vec2 at;
layout(location = 3) in vec3 light;
layout(location = 4) in vec2 lightAt;
uniform mat4 projection, view;
uniform float metres;
uniform vec4 span;
out vec3 vPlace; out vec3 vFacing; out vec2 vAt; out vec3 vLight; out vec2 vLightAt;
void main() {
  vPlace = corner * metres;
  vFacing = facing;
  vAt = span.xy + at * span.zw;
  vLight = light;
  vLightAt = lightAt;
  gl_Position = projection * view * vec4(vPlace, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPlace; in vec3 vFacing; in vec2 vAt; in vec3 vLight; in vec2 vLightAt;
uniform sampler2D picture, lightMap, outside;
uniform samplerCube shine;
uniform vec3 eye, colour, glow, box0, box1, middle;
uniform vec2 surface;      // rough, metal
uniform vec4 kind;         // has a light map, glows by itself, cut out, the floor
uniform float exposure, sizes;
out vec4 shown;
/** The window in the left wall: from z to z, from y to y (m). */
const vec4 WINDOW = vec4(-3.7, -0.5, -1.48, 0.95);

vec3 decoded(vec3 c) { return (exp2(c * 9.002815) - 1.0) / 8.0; }

/** What lies far outside the window, looking along 'd'. */
vec2 outsideAt(vec3 d) { return vec2(0.5 + atan(d.z, -d.x) / 3.14159265, (${VIEW[0]}.0 - degrees(asin(d.y))) / ${VIEW[0] - VIEW[1]}.0); }
const vec3 DAY = vec3(1.95, 1.9, 1.82);

// AgX, as Three.js has it (MIT).
vec3 toned(vec3 c) {
  c *= exposure;
  c = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956) * c;
  c = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859) * c;
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.499999, 0.0, 1.0);
  vec3 d = c * c, e = d * d;
  c = 15.5 * e * d - 40.14 * e * c + 31.96 * e - 6.868 * d * c + 0.4298 * d + 0.1191 * c - 0.00232;
  c = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405) * c;
  c = pow(max(vec3(0.0), c), vec3(2.2));
  c = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187) * c;
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec4 p = texture(picture, vAt);
  if (kind.z > 0.5 && p.a < 0.5) discard;
  vec3 own = p.rgb * colour;
  if (kind.y > 0.5) { shown = vec4(toned(own), 1.0); return; }
  vec3 light = decoded(kind.x > 0.5 ? texture(lightMap, vLightAt).rgb : vLight);
  vec3 toEye = normalize(eye - vPlace);
  vec3 n = normalize(vFacing);
  float faces = dot(n, toEye);
  if (faces < 0.0) { n = -n; faces = -faces; }
  vec3 back = reflect(-toEye, n);
  // To where in the room's box the look goes, and from its middle to there.
  vec3 far = max((box1 - vPlace) / back, (box0 - vPlace) / back);
  vec3 there = vPlace + back * min(far.x, min(far.y, far.z)) - middle;
  float rough = surface.x;
  float level = clamp(sizes + log2(rough * rough * 0.9 + 0.004), 0.0, sizes);
  vec3 seen = kind.w > 0.5
    ? 0.5 * textureLod(shine, there, 0.9).rgb + 0.5 * textureLod(shine, there, 2.0).rgb
    : textureLod(shine, there, level).rgb * clamp(dot(light, vec3(0.333)) / 3.0, 0.08, 1.0);
  if (kind.w > 0.5 && back.x < 0.0) {
    // The window in the floor: not as from the room's middle, for it is far away. Its frame is a blur of bars.
    vec3 hit = vPlace + back * (-3.0 - vPlace.x) / back.x;
    float soft = 0.03 + 0.03 * length(hit - vPlace);
    vec2 in2 = smoothstep(vec2(-soft), vec2(soft), vec2(hit.z - WINDOW.x, hit.y - WINDOW.z)) * smoothstep(vec2(-soft), vec2(soft), vec2(WINDOW.y - hit.z, WINDOW.w - hit.y));
    float bars = min(abs(fract((hit.z - WINDOW.x) / 1.0667 + 0.5) - 0.5) * 1.0667, abs(hit.y - 0.42));
    float open = in2.x * in2.y * mix(1.0 - 0.02 / soft, 1.0, smoothstep(0.0, soft, bars));
    seen = mix(seen, textureLod(outside, outsideAt(normalize(back)), 3.5).rgb * DAY, open);
  }
  vec3 at0 = mix(vec3(0.04), own, surface.y);
  // Karis' fit of how much of what shines comes back.
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * faces)) * r.x + r.y;
  vec3 much = at0 * (-1.04 * a + r.z) + (1.04 * a + r.w);
  vec3 c = own * (1.0 - surface.y) * light * 0.3183099 * (1.0 - much) + seen * much;
  c += glow * mix(0.42, 1.0, pow(faces, 1.4));
  shown = vec4(toned(c), 1.0);
}`;

const VIEW_VERTEX = `#version 300 es
layout(location = 0) in vec3 corner;
uniform mat4 projection, view;
out vec3 vPlace;
void main() { vPlace = corner; gl_Position = projection * view * vec4(corner, 1.0); }`;
const VIEW_FRAGMENT = FRAGMENT
  .slice(0, FRAGMENT.indexOf('void main()'))
  .replace('in vec3 vPlace; in vec3 vFacing; in vec2 vAt; in vec3 vLight; in vec2 vLightAt;', 'in vec3 vPlace;')
  + `void main() {
  vec3 d = normalize(vPlace - eye);
  shown = vec4(toned(texture(picture, outsideAt(d)).rgb * DAY), 1.0);
}`;
/** Where the view is drawn: five walls far outside the window. */
const OUTSIDE = (() => {
  const [x0, x1, y0, y1, z0, z1] = [-9, -3.24, -4, 9, -11, 7];
  const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d];
  return new Float32Array([
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]), ...quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]),
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]), ...quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]),
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]),
  ]);
})();

/** A picture out of the file, decoded off the page's own thread where the browser can. */
async function pictureFrom(bytes) {
  const blob = new Blob([bytes], { type: 'image/webp' });
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    } catch { /* an older browser: as an element, below */ }
  }
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The room drawn on one canvas: one of its own, or the page's renderer's. Answers to what `RoomPainter` of the SDK does. */
class Painter {
  constructor(room, context) {
    this.room = room;
    this.shared = Boolean(context);
    this.canvas = context ? context.canvas : document.createElement('canvas');
    this.gl = context ?? this.canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!this.gl || typeof WebGL2RenderingContext === 'undefined' || !(this.gl instanceof WebGL2RenderingContext)) throw new Error('The furnished room needs WebGL 2.');
    this.made = null;
    this.took = 1;
    this.eye = new Float32Array(3);
    this.lens = new Float32Array(16);
    this.canvas.addEventListener('webglcontextlost', (event) => {
      if (!this.shared) event.preventDefault();
      this.made = null;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.build().catch((err) => console.warn('[QUAR] The made-up room did not come back:', err));
    });
  }

  /** Everything decoded, uploaded and compiled. */
  async build() {
    const { gl, room } = this;
    const { head } = room;
    const pictures = await Promise.all(head.pictures.map((one) => pictureFrom(room.bytes(one.at))));
    const lights = await Promise.all(Object.entries(head.planes).map(async ([name, at]) => [name, await pictureFrom(room.bytes(at))]));
    const view = await pictureFrom(room.bytes(head.view));
    const shine = await Promise.all(head.shine.faces.map(async (at) => room.levels(await pictureFrom(room.bytes(at)), head.shine.size)));
    if (gl.isContextLost()) return;
    const made = { pictures: [], lights: new Map(), batches: [] };
    if (this.shared) {
      // Pictures read as they are, whatever the page's renderer left set for its own.
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      for (const name of ['UNPACK_ROW_LENGTH', 'UNPACK_SKIP_ROWS', 'UNPACK_SKIP_PIXELS', 'UNPACK_IMAGE_HEIGHT', 'UNPACK_SKIP_IMAGES']) gl.pixelStorei(gl[name], 0);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    const texture = (image, { plain = false, wrap = gl.CLAMP_TO_EDGE } = {}) => {
      const one = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, one);
      if (image) gl.texImage2D(gl.TEXTURE_2D, 0, plain ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, plain ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
      if (!plain) gl.generateMipmap(gl.TEXTURE_2D);
      if (!plain && sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      image?.close?.();
      return one;
    };
    made.white = texture(null, { plain: true });
    made.pictures = pictures.map((image, i) => texture(image, { wrap: head.pictures[i].wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE }));
    for (const [name, image] of lights) made.lights.set(name, texture(image, { plain: true }));
    made.view = texture(view);
    made.shine = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, made.shine);
    shine.forEach((levels, face) => levels.forEach(({ size, data }, level) => gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, level, gl.RGBA16F, size, size, 0, gl.RGBA, gl.FLOAT, data)));
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    made.program = this.program(VERTEX, FRAGMENT);
    made.viewProgram = this.program(VIEW_VERTEX, VIEW_FRAGMENT);
    const array = (fill, order) => {
      const one = gl.createVertexArray();
      gl.bindVertexArray(one);
      const corners = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      fill();
      if (order) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
      }
      gl.bindVertexArray(null);
      return one;
    };
    for (const batch of head.batches) {
      const vertices = array(() => {
        gl.bufferData(gl.ARRAY_BUFFER, room.bytes(batch.corners), gl.STATIC_DRAW);
        for (let i = 0; i < 5; i += 1) gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(0, 3, gl.SHORT, false, 20, 0);
        gl.vertexAttribPointer(1, 3, gl.BYTE, true, 20, 8);
        gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 20, 12);
        gl.vertexAttribPointer(3, 3, gl.UNSIGNED_BYTE, true, 20, 16);
        gl.vertexAttribPointer(4, 2, gl.UNSIGNED_SHORT, true, 20, 16);
      }, room.bytes(batch.order));
      const boost = batch.picture >= 0 ? head.pictures[batch.picture].boost : 1;
      made.batches.push({ ...batch, colour: batch.colour.map((v) => v * boost), vertices, floor: batch.plane === 'floor' });
    }
    made.outside = array(() => {
      gl.bufferData(gl.ARRAY_BUFFER, OUTSIDE, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    made.levels = Math.log2(head.shine.size);
    this.made = made;
    if (!this.shared) this.canvas.style.visibility = '';
  }

  program(vertex, fragment) {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) || 'a shader did not compile');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) || 'the program did not link');
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i += 1) {
      const { name } = gl.getActiveUniform(program, i);
      at[name] = gl.getUniformLocation(program, name);
    }
    return { program, at };
  }

  /** Its own canvas as large as asked for, or as fine as this computer draws in `LONGEST`: the browser makes it larger. */
  resize(width, height) {
    if (this.shared) return;
    const share = Math.max(COARSEST, Math.min(1, Math.sqrt(LONGEST / (this.took * ((width * height) / 2 ** 20)))));
    const [w, h] = [Math.round(width * share), Math.round(height * share)];
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  /** On its own canvas: the room as the camera with this projection and view sees it. */
  draw(projection, view) {
    const { gl } = this;
    if (!this.made) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.3, 0.26, 0.22, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.paint(projection, view);
  }

  /** On the page's renderer: everything cleared as the room wants it, once a frame. Whether the room can be drawn. */
  clearShared() {
    const { gl } = this;
    if (!this.made || gl.isContextLost()) return false;
    gl.bindVertexArray(null);
    for (const what of ['SCISSOR_TEST', 'STENCIL_TEST', 'CULL_FACE', 'SAMPLE_ALPHA_TO_COVERAGE', 'RASTERIZER_DISCARD', 'POLYGON_OFFSET_FILL', 'BLEND']) gl.disable(gl[what]);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.stencilMask(0xff);
    gl.depthRange(0, 1);
    gl.clearColor(0.3, 0.26, 0.22, 1);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    return true;
  }

  /** One eye's view into the framebuffer bound, within `viewport`. */
  drawView(projection, view, viewport) {
    if (!this.made) return;
    this.gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    this.paint(projection, view);
  }

  paint(projection, view) {
    const { gl, made, eye, lens } = this;
    lens.set(projection);
    lens[10] = -(FAR + NEAR) / (FAR - NEAR);
    lens[14] = (-2 * FAR * NEAR) / (FAR - NEAR);
    for (let i = 0; i < 3; i += 1) eye[i] = -(view[4 * i] * view[12] + view[4 * i + 1] * view[13] + view[4 * i + 2] * view[14]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    // (Another's samplers would hold over these textures' own settings.)
    for (let i = 0; i < 4; i += 1) gl.bindSampler(i, null);
    let { program, at } = made.program;
    gl.useProgram(program);
    gl.uniformMatrix4fv(at.projection, false, lens);
    gl.uniformMatrix4fv(at.view, false, view);
    gl.uniform3fv(at.eye, eye);
    gl.uniform1f(at.metres, this.room.head.metres);
    gl.uniform3fv(at.box0, BOX[0]);
    gl.uniform3fv(at.box1, BOX[1]);
    gl.uniform3fv(at.middle, MIDDLE);
    gl.uniform1f(at.exposure, EXPOSURE);
    gl.uniform1f(at.sizes, made.levels);
    gl.uniform1i(at.picture, 0);
    gl.uniform1i(at.lightMap, 1);
    gl.uniform1i(at.shine, 2);
    gl.uniform1i(at.outside, 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, made.view);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, made.shine);
    for (const one of made.batches) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, made.lights.get(one.plane) ?? made.white);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, made.pictures[one.picture] ?? made.white);
      gl.uniform4fv(at.span, one.uv);
      gl.uniform3fv(at.colour, one.colour);
      gl.uniform3fv(at.glow, one.glow ?? [0, 0, 0]);
      gl.uniform2f(at.surface, one.rough, one.metal);
      gl.uniform4f(at.kind, one.plane ? 1 : 0, one.basic ? 1 : 0, one.cut ? 1 : 0, one.floor ? 1 : 0);
      gl.bindVertexArray(one.vertices);
      gl.drawElements(gl.TRIANGLES, one.count, gl.UNSIGNED_SHORT, 0);
    }
    // Last, what is seen through the window: only where nothing of the room stands.
    ({ program, at } = made.viewProgram);
    gl.useProgram(program);
    gl.uniformMatrix4fv(at.projection, false, lens);
    gl.uniformMatrix4fv(at.view, false, view);
    gl.uniform3fv(at.eye, eye);
    gl.uniform1f(at.exposure, EXPOSURE);
    gl.uniform1i(at.picture, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, made.view);
    gl.bindVertexArray(made.outside);
    gl.drawArrays(gl.TRIANGLES, 0, OUTSIDE.length / 3);
    gl.bindVertexArray(null);
  }

  /**
   * How long a million pixels of the room take to draw here (ms): the
   * quickest of a few, for the page is busy loading meanwhile, into a
   * framebuffer of its own. (Read back after each, for a browser says it has
   * drawn before it has.)
   */
  pace() {
    const { gl } = this;
    if (!this.made) return Infinity;
    const size = 1024;
    const [into, colour, depth] = [gl.createFramebuffer(), gl.createRenderbuffer(), gl.createRenderbuffer()];
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, size, size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    // From where a session begins, looking down a little at the table.
    const [c, s] = [Math.cos(0.35), Math.sin(0.35)];
    const view = new Float32Array([1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]);
    const lens = new Float32Array([1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0]);
    const pixel = new Uint8Array(4);
    let best = Infinity;
    for (let i = 0; i < 9 && best > 2 && (i < 4 || best < 60); i += 1) {
      const from = performance.now();
      if (this.clearShared()) this.drawView(lens, view, [0, 0, size, size]);
      gl.readPixels(size / 2, size / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      // (The first is slow with what every first picture has to do.)
      if (i) best = Math.min(best, performance.now() - from);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.deleteFramebuffer(into);
    gl.deleteRenderbuffer(colour);
    gl.deleteRenderbuffer(depth);
    this.took = best;
    return best;
  }

  /** Put away when a session ends, and kept: the next start finds it ready. */
  dispose() {
    if (!this.shared) this.canvas.remove();
  }
}

export class MadeUpRoom {
  /** The room's file, fetched and read. */
  static async load(url) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`The made-up room's file did not load (${answer.status}).`);
    return new MadeUpRoom(await answer.arrayBuffer());
  }

  constructor(file) {
    const start = new DataView(file);
    if (start.getUint32(0) !== 0x524f4f4d) throw new Error('This is not the made-up room\'s file.');
    const length = start.getUint32(4, true);
    this.file = file;
    this.from = 8 + length;
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, length)));
    this.painters = new Map();
  }

  bytes([at, length]) {
    return new Uint8Array(this.file, this.from + at, length);
  }

  /** A face of the room's look, in linear light, and each half its size down to one. */
  levels(image, size) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    c.drawImage(image, 0, 0);
    const d = c.getImageData(0, 0, size, size).data;
    let data = new Float32Array(size * size * 4);
    for (let i = 0; i < data.length; i += 1) data[i] = i % 4 === 3 ? 1 : (2 ** ((d[i] / 255) * 9.002815) - 1) / 8;
    const all = [{ size, data }];
    for (let s = size >> 1; s >= 1; s >>= 1) {
      const small = new Float32Array(s * s * 4);
      for (let y = 0; y < s; y += 1) for (let x = 0; x < s; x += 1) for (let k = 0; k < 4; k += 1) {
        const i = 4 * (2 * y * 2 * s + 2 * x) + k;
        small[4 * (y * s + x) + k] = (data[i] + data[i + 4] + data[i + 8 * s] + data[i + 8 * s + 4]) / 4;
      }
      data = small;
      all.push({ size: s, data });
    }
    return all;
  }

  /** Made ready on the start screen: on a canvas of its own, or on the page's renderer's context (`gl`). */
  async ready(gl) {
    const key = gl ?? 'own';
    if (!this.painters.has(key)) this.painters.set(key, new Painter(this, gl));
    const painter = this.painters.get(key);
    if (!painter.made) await painter.build();
    return painter;
  }

  /** What was made ready, or null: the session then draws its own painted room. */
  painter(gl) {
    const painter = this.painters.get(gl ?? 'own');
    return painter?.made ? painter : null;
  }
}
