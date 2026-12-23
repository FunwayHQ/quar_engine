/**
 * Programs for the graphics chip compiled with the page alive: `begin()`
 * asks for them all at once, then this waits until each is ready, telling
 * `told(done, all)` how far it has come.
 */
export async function compiled(renderer, begin, told = () => {}) {
  const pause = (ms) => new Promise((go) => { setTimeout(go, ms); });
  begin();
  const programs = renderer.info.programs.filter((one) => !one.isReady());
  if (programs.length === 0) return;
  const all = 2 * programs.length;
  const from = performance.now();
  const gl = renderer.getContext();
  for (;;) {
    if (gl.isContextLost()) return;
    const left = programs.filter((one) => !one.isReady()).length;
    told(programs.length - left, all);
    if (left === 0 || performance.now() - from > 90000) break;
    await pause(50);
  }
  // Some drivers finish the work only when a program is first asked about:
  // one at a time, so that the page stays alive.
  for (const [k, one] of programs.entries()) {
    if (gl.isContextLost()) return;
    one.getUniforms();
    told(programs.length + k + 1, all);
    await pause(0);
  }
}
