/**
 * Reads the camera's picture that the browser's AR hands over as a WebGL
 * texture (WebXR's camera access): scaled down on the graphics chip, so that
 * only the small picture is fetched from it. It also draws the picture as
 * the backdrop of a photo (`paint`).
 *
 * It works in the renderer's own WebGL 2 context, during the browser's frame
 * (the texture is only valid then). It changes WebGL's state as it goes: the
 * caller has Three.js take stock again afterwards (`renderer.resetState()`)
 * and puts the frame's render target back.
 */

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  // One triangle that covers the whole drawing: corners (0, 0), (2, 0), (0, 2).
  vec2 p = vec2(float((gl_VertexID & 1) << 1), float(gl_VertexID & 2));
  at = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
// A quarter of a pixel of the small picture, in the texture's coordinates.
uniform vec2 spread;
// 1 where the drawing is to be the texture upside down.
uniform float flip;
// 1 where the drawing goes to an sRGB target, which encodes what it is given:
// the picture's colours, already encoded, are decoded first.
uniform float decode;
in vec2 at;
out vec4 colour;
void main() {
  vec2 uv = vec2(at.x, mix(at.y, 1.0 - at.y, flip));
  // Four samples over each pixel of the small picture, each the mean of the
  // four texels about it: fine detail (a QR code's modules) is averaged, not
  // skipped.
  vec3 sum = texture(picture, uv + vec2(-spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(-spread.x, spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, spread.y)).rgb;
  vec3 c = sum * 0.25;
  c = mix(c, mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)), decode);
  colour = vec4(c, 1.0);
}`;

/** A drawing of one size to read back: its texture, framebuffer and pixels. */
interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  pixels: Uint8Array;
}

export class CameraTextureReader {
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly sampler: WebGLSampler;
  private readonly at: {
    picture: WebGLUniformLocation | null;
    spread: WebGLUniformLocation | null;
    flip: WebGLUniformLocation | null;
    decode: WebGLUniformLocation | null;
  };
  /** One for each size read at (a page's picture, the small copy the way up is told from). */
  private readonly targets = new Map<string, Target>();

  constructor(private readonly gl: WebGL2RenderingContext) {
    const shader = (kind: number, source: string): WebGLShader => {
      const made = gl.createShader(kind);
      if (!made) throw new Error('No shader');
      gl.shaderSource(made, source);
      gl.compileShader(made);
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(made) || 'Shader did not compile');
      return made;
    };
    const program = gl.createProgram();
    if (!program) throw new Error('No program');
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
    this.program = program;
    this.at = {
      picture: gl.getUniformLocation(program, 'picture'),
      spread: gl.getUniformLocation(program, 'spread'),
      flip: gl.getUniformLocation(program, 'flip'),
      decode: gl.getUniformLocation(program, 'decode'),
    };
    const vao = gl.createVertexArray();
    const sampler = gl.createSampler();
    if (!vao || !sampler) throw new Error('No vertex array or sampler');
    this.vao = vao;
    // The browser's texture is not ours to change: how it is sampled is set
    // on a sampler of our own instead.
    this.sampler = sampler;
    gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** The drawing of this size to read back, made the first time it is wanted. */
  private prepare(width: number, height: number): Target {
    const key = `${width}x${height}`;
    const kept = this.targets.get(key);
    if (kept) return kept;
    const gl = this.gl;
    // A size not read again for a while is let go: at most three are kept.
    if (this.targets.size >= 3) this.release();
    const target = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!target || !framebuffer) throw new Error('No texture or framebuffer');
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(target);
      throw new Error(`The picture could not be drawn for reading (framebuffer status ${status})`);
    }
    const made = { texture: target, framebuffer, pixels: new Uint8Array(width * height * 4) };
    this.targets.set(key, made);
    return made;
  }

  /**
   * The texture's picture, `width` x `height`, RGBA rows from the top.
   * `bottomUp`: the texture's first row is the bottom of the picture, as
   * WebGL draws. The pixels are valid until the next read at that size.
   */
  read(texture: WebGLTexture, width: number, height: number, bottomUp: boolean): Uint8Array {
    const gl = this.gl;
    const target = this.prepare(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    // readPixels hands back the drawing's bottom row first, and that row has
    // to be the top of the picture.
    this.draw(texture, width, height, bottomUp, false);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, target.pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return target.pixels;
  }

  /**
   * Draw the texture's picture over the whole of the framebuffer that is
   * bound, `width` x `height`, the right way up as WebGL draws (the top of
   * the picture at the top of the drawing). `bottomUp` as for `read`.
   * `srgb`: the framebuffer stores sRGB, encoding what is drawn to it.
   */
  paint(texture: WebGLTexture, width: number, height: number, bottomUp: boolean, srgb: boolean): void {
    this.draw(texture, width, height, !bottomUp, srgb);
  }

  private draw(texture: WebGLTexture, width: number, height: number, flip: boolean, decode: boolean): void {
    const gl = this.gl;
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindSampler(0, this.sampler);
    gl.uniform1i(this.at.picture, 0);
    gl.uniform2f(this.at.spread, 0.25 / width, 0.25 / height);
    gl.uniform1f(this.at.flip, flip ? 1 : 0);
    gl.uniform1f(this.at.decode, decode ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindSampler(0, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }

  private release(): void {
    const gl = this.gl;
    for (const target of this.targets.values()) {
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.texture);
    }
    this.targets.clear();
  }

  /** Let go of what it made in the context. */
  dispose(): void {
    this.release();
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteSampler(this.sampler);
  }
}
