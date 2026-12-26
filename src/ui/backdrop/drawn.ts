// Showing the start menu's board without a step change (backdropMount.ts): waiting until its first
// picture is really on the screen (whenDrawn), and switching <html>'s classes so that every part of
// the menu's see-through look fades in with it (showBoardClasses; backdrop.css "The fade in").
// The page (frames, <html>'s classes, the WebGL context) comes in as small interfaces, so this is
// tested without a browser.

/** What whenDrawn needs of the page. */
export interface DrawnPage {
  /** Run `fn` at the next frame (requestAnimationFrame); returns its id. */
  raf(fn: (now: number) => void): number;
  cancelRaf(id: number): void;
  /** <html>'s class list. */
  classes: Pick<DOMTokenList, 'add' | 'remove' | 'contains'>;
  /** The WebGL 2 context the table draws with, or null. */
  gl(): WebGL2RenderingContext | null;
}

/** The warm-up before the fade (whenDrawn): frames in a row... */
export const WARM_STEADY = 2;
/** ... no further apart than this (ms)... */
export const WARM_GAP_MS = 40;
/** ... or this many frames at most. */
export const WARM_MAX_FRAMES = 12;

/**
 * `fn` once the table's next frame (the position or view just asked for) is on the screen: after the
 * frame is drawn, a GPU fence tells when the graphics card has finished it, shader compilation and
 * uploads included (on some devices that work comes well after the frame's own code returned, and a
 * fade started earlier shows an empty layer and then the board in one step). Without a WebGL 2
 * context to ask, the frame after the draw counts as finished.
 * Then the layer is put on the screen almost invisibly (html.bd-warm, backdrop.css), so that the
 * browser's own first work on it (the blur behind the menu's glass, putting the canvas on the
 * screen) happens before the fade rather than during it: `fn` comes once the frames come steadily
 * again (WARM_STEADY in a row no further apart than WARM_GAP_MS, WARM_MAX_FRAMES at most).
 * With `warm` false (the board shows already) that last step is left out.
 * Returns the way to cancel (which also takes bd-warm away); `fn` is called at most once.
 */
export function whenDrawn(onFrame: (fn: () => void) => () => void, page: DrawnPage, fn: () => void, warm = true): () => void {
  let done = false;
  let raf = 0;
  let gl: WebGL2RenderingContext | null = null;
  let fence: WebGLSync | null = null;
  const drop = (): void => {
    if (fence && gl) { try { gl.deleteSync(fence); } catch { /* the context is gone */ } }
    fence = null;
  };
  const shown = (): void => {
    page.classes.add('bd-warm');
    let last = 0;
    let steady = 0;
    let frames = 0;
    const tick = (now: number): void => {
      raf = 0;
      if (done) return;
      frames++;
      steady = last && now - last <= WARM_GAP_MS ? steady + 1 : 0;
      last = now;
      if (steady >= WARM_STEADY || frames >= WARM_MAX_FRAMES) { done = true; fn(); return; }
      raf = page.raf(tick);
    };
    raf = page.raf(tick);
  };
  const poll = (): void => {
    raf = page.raf(() => {
      raf = 0;
      if (done) return;
      let waiting = false;
      if (fence && gl) {
        try { waiting = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED; } catch { waiting = false; }
      }
      if (waiting) { poll(); return; }
      drop();
      if (warm) shown(); else { done = true; fn(); }
    });
  };
  const offFrame = onFrame(() => {
    offFrame();
    if (done) return;
    try {
      gl = page.gl();
      fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
      gl?.flush();
    } catch {
      gl = null;
      fence = null;
    }
    poll();
  });
  return () => {
    done = true;
    offFrame();
    if (raf) page.cancelRaf(raf);
    raf = 0;
    drop();
    if (warm) page.classes.remove('bd-warm');
  };
}

/**
 * The board shows (bd-on) or not. Showing always starts from the warm-up's look (bd-warm): when
 * whenDrawn did not run it (its safety limit ran out first), bd-warm is set here and the page's style
 * worked out once (`flush`), so the pieces that exist only from bd-warm on (the desktop slab's own
 * layer) start at 1 % and fade in like the board, instead of appearing at full strength at once.
 */
export function showBoardClasses(classes: DrawnPage['classes'], on: boolean, flush: () => void): void {
  if (on && !classes.contains('bd-on') && !classes.contains('bd-warm')) {
    classes.add('bd-warm');
    flush();
  }
  if (on) classes.add('bd-on'); else classes.remove('bd-on');
  classes.remove('bd-warm');
}
