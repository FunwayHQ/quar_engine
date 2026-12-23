/**
 * Reading camera frames for the engine: at the camera's own aspect ratio,
 * scaled down, as RGBA pixels.
 */

/** Rectangle that makes a `sw x sh` source cover a `dw x dh` box, centred. */
export function coverRect(sw: number, sh: number, dw: number, dh: number): { x: number; y: number; w: number; h: number; scale: number } {
  const scale = Math.max(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h, scale };
}

/**
 * Size at which frames are handed to the engine: the video's own aspect
 * ratio, longest side at most `maxSide`. Squashing a 16:9 frame into 640x480
 * gives the engine non-square pixels it does not expect.
 */
export function processingSize(videoWidth: number, videoHeight: number, maxSide = 640): { width: number; height: number } {
  const k = Math.min(1, maxSide / Math.max(videoWidth, videoHeight));
  return {
    width: Math.max(2, Math.round((videoWidth * k) / 2) * 2),
    height: Math.max(2, Math.round((videoHeight * k) / 2) * 2),
  };
}

/**
 * Reads the camera's picture through WebGL: the frame is scaled down on the
 * graphics chip, and only the small picture is fetched from it.
 *
 * On many Android phones the camera's frame lives on the graphics chip.
 * Drawing it into an ordinary canvas that is kept in memory means fetching
 * the whole frame, at full size, before it is scaled, and that fetch is the
 * slow part: 77 ms a frame on a Galaxy A51, twice what the engine took.
 */
class GlFrameReader {
  private readonly gl: WebGLRenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private lost = false;

  constructor(private readonly video: HTMLVideoElement, readonly width: number, readonly height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
    });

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
    // The picture's top row goes to the bottom of the drawing, because that
    // is the row `readPixels` hands back first.
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 corner; varying vec2 at; void main() { at = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D picture; varying vec2 at; void main() { gl_FragColor = vec4(texture2D(picture, at).rgb, 1.0); }'));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Program did not link');
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.viewport(0, 0, width, height);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL would not be set up');
  }

  /** The current frame as ImageData, or null if it could not be read this way. */
  read(): ImageData | null {
    const gl = this.gl;
    if (this.lost) return null;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.video);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const pixels = new Uint8ClampedArray(this.width * this.height * 4);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
    if (this.lost || gl.getError() !== gl.NO_ERROR) return null;
    return new ImageData(pixels, this.width, this.height);
  }

  free(): void {
    const lose = this.gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    this.lost = true;
  }
}

/** How a frame grabber reads the picture. */
export type FrameWay = 'canvas' | 'webgl';

/**
 * Grabs camera frames as RGBA at the processing size.
 *
 * There are two ways of getting the picture out of the camera, and which is
 * the faster depends on the phone: through a canvas kept in memory (the
 * browser fetches the frame and scales it there), or through WebGL (the
 * frame is scaled on the graphics chip and only the small picture is
 * fetched). The first frames are read by turns one way and the other, and
 * the way that proves faster is kept; `way` says which ('canvas' or
 * 'webgl'). Both give the same picture to within what scaling leaves open.
 */
export class FrameGrabber {
  /** Each way is tried on this many frames before one is chosen. */
  static TRIALS = 6;

  readonly width: number;
  readonly height: number;
  readonly canvas: HTMLCanvasElement;
  /** The way frames are read once the trial is over; until then, the way the last frame was read. */
  way: FrameWay = 'canvas';
  /** While both ways are on trial: how long each took, frame by frame. */
  trial: { frames: number; canvas: number[]; webgl: number[] } | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private gl: GlFrameReader | null = null;
  /** WebGL has been set up for reading, or given up: with the first frame read, since a grabber whose frames a worker reads needs none. */
  private setUp = false;

  constructor(readonly video: HTMLVideoElement, maxSide = 640) {
    const { width, height } = processingSize(video.videoWidth, video.videoHeight, maxSide);
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No 2D canvas');
    this.ctx = ctx;
  }

  private setUpWebgl(): void {
    this.setUp = true;
    try {
      this.gl = new GlFrameReader(this.video, this.width, this.height);
      this.trial = { frames: 0, canvas: [], webgl: [] };
    } catch {
      // No WebGL to be had here: the canvas it is.
    }
  }

  /** The current camera frame as ImageData (`width` x `height`). */
  grab(): ImageData {
    if (!this.setUp) this.setUpWebgl();
    if (!this.trial) return this.way === 'webgl' ? this.throughWebgl() || this.throughCanvas() : this.throughCanvas();

    const way: FrameWay = this.trial.frames % 2 === 0 ? 'canvas' : 'webgl';
    const began = performance.now();
    const frame = way === 'webgl' ? this.throughWebgl() : this.throughCanvas();
    if (!frame) return this.throughCanvas(); // WebGL gave up, and the trial with it
    const trial = this.trial;
    if (!trial) return frame;
    trial[way].push(performance.now() - began);
    trial.frames += 1;
    this.way = way;
    if (trial.frames >= 2 * FrameGrabber.TRIALS) {
      // The first reading each way pays for setting up; the later ones tell.
      const typical = (times: number[]) => {
        const later = times.slice(Math.floor(times.length / 3)).sort((a, b) => a - b);
        return later[Math.floor(later.length / 2)];
      };
      this.settle(typical(trial.webgl) < typical(trial.canvas) ? 'webgl' : 'canvas');
    }
    return frame;
  }

  /** Keep to one way from here on. */
  settle(way: FrameWay): void {
    if (!this.setUp) this.setUpWebgl();
    this.way = way === 'webgl' && this.gl ? 'webgl' : 'canvas';
    this.trial = null;
    if (this.way === 'canvas' && this.gl) {
      this.gl.free();
      this.gl = null;
    }
  }

  /** Let go of the graphics context, if one is held. */
  free(): void {
    this.setUp = true;
    if (this.gl) {
      this.gl.free();
      this.gl = null;
    }
    this.trial = null;
    this.way = 'canvas';
  }

  throughCanvas(): ImageData {
    this.ctx.drawImage(this.video, 0, 0, this.width, this.height);
    return this.ctx.getImageData(0, 0, this.width, this.height);
  }

  /** Null, with WebGL given up for good, if the frame could not be read that way. */
  throughWebgl(): ImageData | null {
    const frame = this.gl ? this.gl.read() : null;
    if (!frame) this.settle('canvas');
    return frame;
  }
}
