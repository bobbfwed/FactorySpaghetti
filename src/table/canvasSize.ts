// The size the table's canvas is drawn at, in CSS pixels. The canvas is not always on the page (the
// text view, between two screens): it has no size of its own then, and its `width` counts device
// pixels, so the size it had on the page last is remembered here instead of being read back from it.

export interface Size { readonly w: number; readonly h: number }

export class CanvasSize {
  private last: Size;

  /** `set`: draw at this size from now on (WebGLRenderer.setSize). Make it before the renderer: a new canvas's own size counts until it is on a page. */
  constructor(private readonly canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight' | 'width' | 'height' | 'isConnected'>, private readonly set: (w: number, h: number) => void) {
    this.last = { w: canvas.width || 1, h: canvas.height || 1 };
  }

  /** Draw at the size the canvas has on the page; without one, at the size it had there last. */
  fit(): Size {
    this.last = { w: this.canvas.clientWidth || this.last.w, h: this.canvas.clientHeight || this.last.h };
    this.set(this.last.w, this.last.h);
    return this.last;
  }

  /** Off the page nothing is seen of it: the smallest picture, until it is on a page again (`fit`). False: it is on a page. */
  putAway(): boolean {
    if (this.canvas.isConnected) return false;
    this.set(1, 1);
    return true;
  }
}
