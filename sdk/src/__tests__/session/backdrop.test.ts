/**
 * The camera's picture drawn in step with the scene (`engine/backdrop.ts`):
 * a frame kept as the tracker reads it is drawn only once it is shown, so
 * that the picture and the scene drawn from its pose reach the screen
 * together. jsdom has no WebGL: a recording stand-in takes its place.
 */

import { CameraBackdrop, backdropFromAddress } from '../../session/engine/backdrop';

interface Recorded {
  uploads: Array<{ texture: unknown; source: unknown }>;
  draws: unknown[];
  failUpload: boolean;
}

/** A WebGL context that does nothing but note which texture was filled and which drawn. */
function fakeWebGL(recorded: Recorded): WebGLRenderingContext {
  let bound: unknown = null;
  let made = 0;
  const methods: Record<string, unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getError: () => 'NO_ERROR',
    createShader: () => ({}),
    createProgram: () => ({}),
    createBuffer: () => ({}),
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
    createTexture: () => ({ texture: (made += 1) }),
    bindTexture: (_target: unknown, texture: unknown) => {
      bound = texture;
    },
    texImage2D: (...args: unknown[]) => {
      if (recorded.failUpload) throw new DOMException('The frame could not be read', 'SecurityError');
      recorded.uploads.push({ texture: bound, source: args[args.length - 1] });
    },
    drawArrays: () => {
      recorded.draws.push(bound);
    },
    getExtension: () => null,
  };
  return new Proxy({} as WebGLRenderingContext, {
    get: (_target, key) => {
      if (typeof key !== 'string') return undefined;
      if (key in methods) return methods[key];
      // Constants as their own names; every other call does nothing.
      return /^[A-Z0-9_]+$/.test(key) ? key : () => undefined;
    },
  });
}

function withFakeWebGL(recorded: Recorded): () => void {
  const original = HTMLCanvasElement.prototype.getContext;
  const contexts = new WeakMap<HTMLCanvasElement, WebGLRenderingContext>();
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement, kind: string) {
    if (kind !== 'webgl') return null;
    let gl = contexts.get(this);
    if (!gl) {
      gl = fakeWebGL(recorded);
      contexts.set(this, gl);
    }
    return gl;
  } as typeof HTMLCanvasElement.prototype.getContext;
  return () => {
    HTMLCanvasElement.prototype.getContext = original;
  };
}

const video = (width: number, height: number) => ({ videoWidth: width, videoHeight: height }) as HTMLVideoElement;

describe('CameraBackdrop', () => {
  let recorded: Recorded;
  let restore: () => void;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    recorded = { uploads: [], draws: [], failUpload: false };
    restore = withFakeWebGL(recorded);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    restore();
    warn.mockRestore();
  });

  it('draws a frame kept only once it is shown, at the frame\'s own size', () => {
    const backdrop = new CameraBackdrop();
    expect(backdrop.works).toBe(true);
    expect(backdrop.canvas.style.visibility).toBe('hidden');
    expect(backdrop.canvas.style.objectFit).toBe('cover');

    const frame = video(720, 1280);
    const first = backdrop.take(frame);
    expect(first).toBeGreaterThan(0);
    expect(recorded.uploads).toHaveLength(1);
    expect(recorded.uploads[0].source).toBe(frame);
    // Kept, not shown: its pose is not where the scene is drawn from yet.
    expect(backdrop.draw()).toBe(false);
    expect(backdrop.drawn).toBe(false);
    expect(recorded.draws).toHaveLength(0);

    backdrop.show(first);
    expect(backdrop.draw()).toBe(true);
    expect(backdrop.drawn).toBe(true);
    expect(recorded.draws).toEqual([recorded.uploads[0].texture]);
    expect(backdrop.canvas.width).toBe(720);
    expect(backdrop.canvas.height).toBe(1280);
    expect(backdrop.canvas.style.visibility).toBe('visible');
  });

  it('keeps showing the frame shown while the next one waits for its pose', () => {
    const backdrop = new CameraBackdrop();
    const frame = video(640, 480);
    const first = backdrop.take(frame);
    backdrop.show(first);
    backdrop.draw();
    const shownTexture = recorded.draws[0];

    const second = backdrop.take(frame);
    const waitingTexture = recorded.uploads[1].texture;
    expect(waitingTexture).not.toBe(shownTexture);
    backdrop.draw();
    expect(recorded.draws[1]).toBe(shownTexture);

    backdrop.show(second);
    backdrop.draw();
    expect(recorded.draws[2]).toBe(waitingTexture);
    // The next frame is kept where the one before it was.
    backdrop.take(frame);
    expect(recorded.uploads[2].texture).toBe(shownTexture);
  });

  it('passes over a number that is not the last frame kept', () => {
    const backdrop = new CameraBackdrop();
    const frame = video(640, 480);
    const first = backdrop.take(frame);
    const second = backdrop.take(frame);
    backdrop.show(first);
    expect(backdrop.draw()).toBe(false);
    backdrop.show(second);
    expect(backdrop.draw()).toBe(true);
    backdrop.show(0);
    expect(backdrop.draw()).toBe(true);
  });

  it('says when it last showed a frame', () => {
    const backdrop = new CameraBackdrop();
    expect(backdrop.shownAt).toBe(-Infinity);
    const now = jest.spyOn(performance, 'now').mockReturnValue(1234);
    try {
      const taken = backdrop.take(video(640, 480));
      expect(backdrop.shownAt).toBe(-Infinity);
      backdrop.show(taken);
      expect(backdrop.shownAt).toBe(1234);
    } finally {
      now.mockRestore();
    }
  });

  it('shows a frame at once where nothing waits for a pose', () => {
    const backdrop = new CameraBackdrop();
    backdrop.showNow(video(640, 480));
    expect(backdrop.draw()).toBe(true);
  });

  it('keeps nothing from a video that has no frame yet', () => {
    const backdrop = new CameraBackdrop();
    expect(backdrop.take(video(0, 0))).toBe(0);
    expect(recorded.uploads).toHaveLength(0);
  });

  it('leaves the video to show where a frame cannot be kept', () => {
    recorded.failUpload = true;
    const backdrop = new CameraBackdrop();
    expect(backdrop.take(video(640, 480))).toBe(0);
    expect(backdrop.works).toBe(false);
    expect(backdrop.canvas.style.visibility).toBe('hidden');
    expect(backdrop.draw()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('hides itself while its context is lost, and draws again once it is back', () => {
    const backdrop = new CameraBackdrop();
    backdrop.show(backdrop.take(video(640, 480)));
    expect(backdrop.draw()).toBe(true);

    const lost = new Event('webglcontextlost', { cancelable: true });
    backdrop.canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(backdrop.canvas.style.visibility).toBe('hidden');
    expect(backdrop.draw()).toBe(false);
    expect(backdrop.take(video(640, 480))).toBe(0);

    backdrop.canvas.dispatchEvent(new Event('webglcontextrestored'));
    backdrop.show(backdrop.take(video(640, 480)));
    expect(backdrop.draw()).toBe(true);
    expect(backdrop.canvas.style.visibility).toBe('visible');
  });

  it('lets its canvas go', () => {
    const backdrop = new CameraBackdrop();
    document.body.append(backdrop.canvas);
    backdrop.dispose();
    expect(backdrop.canvas.isConnected).toBe(false);
    expect(backdrop.works).toBe(false);
  });
});

describe('CameraBackdrop without WebGL', () => {
  it('does not work, and the video shows', () => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    try {
      const backdrop = new CameraBackdrop();
      expect(backdrop.works).toBe(false);
      expect(backdrop.take(video(640, 480))).toBe(0);
      expect(backdrop.draw()).toBe(false);
    } finally {
      HTMLCanvasElement.prototype.getContext = original;
    }
  });
});

describe('backdropFromAddress', () => {
  it('reads ?backdrop=frame|video and nothing else', () => {
    expect(backdropFromAddress('?backdrop=video')).toBe('video');
    expect(backdropFromAddress('?tracking=engine&backdrop=frame')).toBe('frame');
    expect(backdropFromAddress('?backdrop=browser')).toBeUndefined();
    expect(backdropFromAddress('')).toBeUndefined();
  });
});
