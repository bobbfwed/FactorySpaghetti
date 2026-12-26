// The size of the table's canvas (canvasSize.ts): a canvas that is off the page must never be measured
// by its own width, which counts device pixels: it grew by the pixel ratio at every closing of the guide.

import { describe, expect, it } from 'vitest';
import { CanvasSize } from '../canvasSize';

/** A canvas and a renderer at pixel ratio 2, as Three.js sets the canvas's own size. */
function setup(): { canvas: { clientWidth: number; clientHeight: number; width: number; height: number; isConnected: boolean }; size: CanvasSize; page(w: number, h: number): void } {
  const canvas = { clientWidth: 0, clientHeight: 0, width: 300, height: 150, isConnected: false };
  const size = new CanvasSize(canvas, (w, h) => { canvas.width = w * 2; canvas.height = h * 2; });
  return { canvas, size, page: (w, h) => { canvas.isConnected = w > 0; canvas.clientWidth = w; canvas.clientHeight = h; } };
}

describe('the size of the table\'s canvas', () => {
  it('follows the page', () => {
    const { canvas, size, page } = setup();
    page(412, 915);
    expect(size.fit()).toEqual({ w: 412, h: 915 });
    expect([canvas.width, canvas.height]).toEqual([824, 1830]);
    page(915, 412);
    expect(size.fit()).toEqual({ w: 915, h: 412 });
  });

  it('off the page it keeps the size it had there, however often it is asked', () => {
    const { canvas, size, page } = setup();
    for (let i = 0; i < 5; i++) expect(size.fit()).toEqual({ w: 300, h: 150 });
    page(412, 915);
    size.fit();
    page(0, 0);
    for (let i = 0; i < 5; i++) expect(size.fit()).toEqual({ w: 412, h: 915 });
    expect([canvas.width, canvas.height]).toEqual([824, 1830]);
  });

  it('put away off the page it is as small as can be, and right again on the next page', () => {
    const { canvas, size, page } = setup();
    page(412, 915);
    size.fit();
    expect(size.putAway()).toBe(false);
    expect(canvas.width).toBe(824);
    page(0, 0);
    // The guide draws an example, larger than the canvas, and closes; again and again.
    for (let i = 0; i < 4; i++) {
      canvas.width = 2000;
      expect(size.putAway()).toBe(true);
      expect([canvas.width, canvas.height]).toEqual([2, 2]);
    }
    expect(size.fit()).toEqual({ w: 412, h: 915 });
    page(800, 600);
    expect(size.fit()).toEqual({ w: 800, h: 600 });
  });
});
