/**
 * Reads the camera's picture that the browser's AR hands over as a WebGL
 * texture (WebXR's camera access): scaled down on the graphics chip, so that
 * only the small picture is fetched from it.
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
// 1 where the texture's first row is the bottom of the picture.
uniform float bottomUp;
in vec2 at;
out vec4 colour;
void main() {
  // readPixels hands back the drawing's bottom row first, and that row has
  // to be the top of the picture.
  vec2 uv = vec2(at.x, mix(at.y, 1.0 - at.y, bottomUp));
  // Four samples over each pixel of the small picture, each the mean of the
  // four texels about it: fine detail (a QR code's modules) is averaged, not
  // skipped.
  vec3 sum = texture(picture, uv + vec2(-spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, -spread.y)).rgb
    + texture(picture, uv + vec2(-spread.x, spread.y)).rgb
    + texture(picture, uv + vec2(spread.x, spread.y)).rgb;
  colour = vec4(sum * 0.25, 1.0);
}`;

export class CameraTextureReader {
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly sampler: WebGLSampler;
  private readonly at: { picture: WebGLUniformLocation | null; spread: WebGLUniformLocation | null; bottomUp: WebGLUniformLocation | null };
  private target: WebGLTexture | null = null;
  private framebuffer: WebGLFramebuffer | null = null;
  private width = 0;
  private height = 0;
  private pixels = new Uint8Array(0);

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
      bottomUp: gl.getUniformLocation(program, 'bottomUp'),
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

  /** The small picture's texture and framebuffer, made again when its size changes. */
  private prepare(width: number, height: number): void {
    if (this.framebuffer && width === this.width && height === this.height) return;
    const gl = this.gl;
    this.release();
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
    this.target = target;
    this.framebuffer = framebuffer;
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 4);
  }

  /**
   * The texture's picture, `width` x `height`, RGBA rows from the top.
   * `bottomUp`: the texture's first row is the bottom of the picture, as
   * WebGL draws. The pixels are valid until the next call.
   */
  read(texture: WebGLTexture, width: number, height: number, bottomUp: boolean): Uint8Array {
    const gl = this.gl;
    this.prepare(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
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
    gl.uniform1f(this.at.bottomUp, bottomUp ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
    gl.bindSampler(0, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.pixels;
  }

  private release(): void {
    const gl = this.gl;
    if (this.framebuffer) gl.deleteFramebuffer(this.framebuffer);
    if (this.target) gl.deleteTexture(this.target);
    this.framebuffer = null;
    this.target = null;
    this.width = 0;
    this.height = 0;
  }

  /** Let go of what it made in the context. */
  dispose(): void {
    this.release();
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteSampler(this.sampler);
  }
}
