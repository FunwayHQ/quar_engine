/**
 * The camera's picture drawn by the page, in step with what is drawn over it.
 *
 * A `<video>` element shows each camera frame as soon as the browser has it
 * (Safari on an iPhone draws it on a layer of its own), while the page draws
 * the scene for that frame only once the tracker has been through it. On a
 * recording from an iPhone 13 Pro in Safari (2026-12-16) the page heard of a
 * frame 7 ms after it was taken (2 to 16), and the tracker took 6 ms more:
 * what was drawn reached the screen about a frame after the picture it
 * belonged to, and every tremor of the hand showed as the drawing shaking
 * against the picture, while the poses themselves stayed within 0.05 px of
 * the picture they were found in (`tools/replay.mjs --slide`). The browser's
 * own AR draws the two together, and was steadier on the Android phone.
 *
 * So the frame given to the tracker is kept on the graphics chip as it is
 * read (`take`), shown once its pose has been put in the world (`show`), and
 * drawn (`draw`) on a canvas of its own, behind the page's, in the frame in
 * which the scene is drawn with that pose. The canvas is the frame's own size
 * and covers the stage as the video does, so the picture is as sharp as the
 * video's.
 */

/**
 * How the engine shows the camera's picture: 'frame', the frame the tracker
 * was given, drawn in step with the scene; 'video', the camera's `<video>` as
 * the browser plays it (as until 0.6.0).
 */
export type BackdropMode = 'frame' | 'video';

/** `?backdrop=frame|video` in the page's address, or undefined. */
export function backdropFromAddress(search: string = typeof location === 'undefined' ? '' : location.search): BackdropMode | undefined {
  const value = new URLSearchParams(search).get('backdrop');
  return value === 'frame' || value === 'video' ? value : undefined;
}

const VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() {
  // The picture's top row at the top of the canvas.
  at = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D picture;
varying vec2 at;
void main() {
  gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0);
}`;

/** What a frame source has to give: its size and its pixels for WebGL. */
export type BackdropSource = HTMLVideoElement;

/**
 * The camera's picture on a canvas of its own (`canvas`, to be put in the
 * stage just above the video and below the page's canvas). Where WebGL
 * cannot be had, or a frame cannot be kept, `works` is false and the canvas
 * stays hidden: the video beneath shows as it always did.
 */
export class CameraBackdrop {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private readonly textures: Array<WebGLTexture | null> = [null, null];
  private readonly sizes: Array<[number, number]> = [
    [0, 0],
    [0, 0],
  ];
  /** The slot shown, or -1. */
  private shown = -1;
  /** The slot taken and not yet shown, or -1. */
  private pending = -1;
  /** Frames taken so far; the pending one's number. */
  private taken = 0;
  private pendingNumber = 0;
  private lost = false;
  private failed = false;
  /** A frame was drawn in the frame drawn now (for a photo). */
  private drawnNow = false;
  /** When a frame was last shown (`performance.now()`), or -Infinity. */
  private shownTime = -Infinity;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    canvas.className = 'stage-layer backdrop';
    // As the video is styled, so that the picture covers the stage the same
    // way on any page; hidden until it holds a frame.
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      pointerEvents: 'none',
      visibility: 'hidden',
    });
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', this.contextLost);
    canvas.addEventListener('webglcontextrestored', this.contextRestored);
    this.setUp();
  }

  /** Whether frames can be kept and drawn here. */
  get works(): boolean {
    return this.gl !== null && !this.failed;
  }

  /** When a frame was last shown (`performance.now()`), or -Infinity before the first. */
  get shownAt(): number {
    return this.shownTime;
  }

  /** Whether the canvas showed a frame in the frame drawn now (`draw` was called and drew). */
  get drawn(): boolean {
    return this.drawnNow;
  }

  /**
   * Keep the source's present frame. Call it as the tracker's frame is read,
   * so that both are the same camera frame. Returns the frame's number for
   * `show`, or 0 where it could not be kept.
   */
  take(source: BackdropSource): number {
    const gl = this.gl;
    if (!gl || this.lost || this.failed) return 0;
    const width = source.videoWidth;
    const height = source.videoHeight;
    if (!width || !height) return 0;
    const slot = this.shown === 0 ? 1 : 0;
    gl.bindTexture(gl.TEXTURE_2D, this.textures[slot]);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch (err) {
      this.fail('The camera\'s frame could not be kept for drawing', err);
      return 0;
    }
    this.sizes[slot] = [width, height];
    this.pending = slot;
    this.taken += 1;
    this.pendingNumber = this.taken;
    return this.taken;
  }

  /**
   * From the next drawing on, show the frame `take` numbered: once its pose
   * is where the scene is drawn from. A number other than the last taken is
   * passed over.
   */
  show(frame: number): void {
    if (frame === 0 || frame !== this.pendingNumber || this.pending < 0) return;
    this.shown = this.pending;
    this.pending = -1;
    this.shownTime = performance.now();
  }

  /** Keep the present frame and show it at once (a frame the tracker is not given). */
  showNow(source: BackdropSource): void {
    this.show(this.take(source));
  }

  /**
   * Draw the frame shown. Call it in every frame drawn, before the scene is,
   * so that the two reach the screen together, and a photo taken once the
   * scene is drawn finds the picture still on the canvas.
   */
  draw(): boolean {
    this.drawnNow = false;
    const gl = this.gl;
    if (!gl || this.lost || this.failed || this.shown < 0) return false;
    const [width, height] = this.sizes[this.shown];
    const { canvas } = this;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[this.shown]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (canvas.style.visibility !== 'visible') canvas.style.visibility = 'visible';
    this.drawnNow = true;
    return true;
  }

  /** Let the canvas and its context go. */
  dispose(): void {
    const { canvas } = this;
    canvas.removeEventListener('webglcontextlost', this.contextLost);
    canvas.removeEventListener('webglcontextrestored', this.contextRestored);
    const lose = this.gl?.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    this.gl = null;
    canvas.remove();
  }

  private setUp(): void {
    const gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      this.gl = null;
      return;
    }
    try {
      const shader = (kind: number, source: string): WebGLShader => {
        const made = gl.createShader(kind);
        if (!made) throw new Error('No shader');
        gl.shaderSource(made, source);
        gl.compileShader(made);
        if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(made) || 'The shader did not compile');
        return made;
      };
      const program = gl.createProgram();
      if (!program) throw new Error('No program');
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'The program did not link');
      gl.useProgram(program);

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const corner = gl.getAttribLocation(program, 'corner');
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(gl.getUniformLocation(program, 'picture'), 0);
      gl.activeTexture(gl.TEXTURE0);

      for (let slot = 0; slot < 2; slot += 1) {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.textures[slot] = texture;
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL would not be set up');
      this.gl = gl;
    } catch (err) {
      this.gl = gl;
      this.fail('The camera\'s picture cannot be drawn by the page', err);
    }
  }

  private fail(why: string, err: unknown): void {
    if (!this.failed) console.warn(`[QUAR] ${why}; the browser shows the camera's video instead.`, err);
    this.failed = true;
    this.shown = -1;
    this.pending = -1;
    this.canvas.style.visibility = 'hidden';
  }

  private readonly contextLost = (event: Event): void => {
    // Asked back: the browser gives it back once it can. The video shows meanwhile.
    event.preventDefault();
    this.lost = true;
    this.shown = -1;
    this.pending = -1;
    this.canvas.style.visibility = 'hidden';
  };

  private readonly contextRestored = (): void => {
    this.lost = false;
    this.setUp();
  };
}
