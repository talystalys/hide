import { describe, expect, it } from 'vitest';
import {
  hitTestBoxes,
  moveRect,
  normalizeDragRect,
  resizeRect,
  toImagePixelRect,
} from '../src/core/redaction';
import type { RedactionBox } from '../src/types';

describe('redaction geometry', () => {
  it('normalizes drag rects in all four directions and clamps to [0, 1]', () => {
    const forward = normalizeDragRect(0.2, 0.3, 0.6, 0.8);
    expect(forward.x).toBeCloseTo(0.2);
    expect(forward.y).toBeCloseTo(0.3);
    expect(forward.width).toBeCloseTo(0.4);
    expect(forward.height).toBeCloseTo(0.5);

    // Bottom-right to top-left
    const reversed = normalizeDragRect(0.6, 0.8, 0.2, 0.3);
    expect(reversed.x).toBeCloseTo(0.2);
    expect(reversed.y).toBeCloseTo(0.3);
    expect(reversed.width).toBeCloseTo(0.4);
    expect(reversed.height).toBeCloseTo(0.5);

    // Top-right to bottom-left + out-of-bounds clamping
    const clamped = normalizeDragRect(1.2, -0.1, -0.3, 1.4);
    expect(clamped).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('snaps image pixel coordinates outward using floor/ceil and clamps to bounds', () => {
    const px = toImagePixelRect(
      { x: 0.1009, y: 0.2009, width: 0.2001, height: 0.3001 },
      1000,
      500,
    );
    // x0 = floor(100.9) = 100, x1 = ceil(301.0) = 301
    // y0 = floor(100.45) = 100, y1 = ceil(250.5) = 251
    expect(px).toEqual({ x: 100, y: 100, width: 201, height: 151 });

    // Edge clamping
    const edge = toImagePixelRect({ x: 0.9, y: 0.9, width: 0.2, height: 0.2 }, 800, 600);
    expect(edge.x).toBe(720);
    expect(edge.y).toBe(540);
    expect(edge.x + edge.width).toBe(800);
    expect(edge.y + edge.height).toBe(600);
  });

  it('moves rects within [0, 1] without shrinking width or height', () => {
    const base = { x: 0.4, y: 0.4, width: 0.3, height: 0.2 };

    expect(moveRect(base, 0.5, 0.5)).toEqual({
      x: 0.7,
      y: 0.8,
      width: 0.3,
      height: 0.2,
    });
    expect(moveRect(base, -0.9, -0.9)).toEqual({
      x: 0,
      y: 0,
      width: 0.3,
      height: 0.2,
    });
  });

  it('resizes all four corners while anchoring the opposite corner and enforcing minimums', () => {
    const base = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

    const nw = resizeRect(base, 'nw', 0.1, 0.15, 0.05, 0.05);
    expect(nw.x).toBeCloseTo(0.1);
    expect(nw.y).toBeCloseTo(0.15);
    expect(nw.x + nw.width).toBeCloseTo(0.6);
    expect(nw.y + nw.height).toBeCloseTo(0.6);

    const ne = resizeRect(base, 'ne', 0.8, 0.1, 0.05, 0.05);
    expect(ne.x).toBeCloseTo(0.2);
    expect(ne.y).toBeCloseTo(0.1);
    expect(ne.x + ne.width).toBeCloseTo(0.8);
    expect(ne.y + ne.height).toBeCloseTo(0.6);

    const sw = resizeRect(base, 'sw', 0.1, 0.9, 0.05, 0.05);
    expect(sw.x).toBeCloseTo(0.1);
    expect(sw.y).toBeCloseTo(0.2);
    expect(sw.x + sw.width).toBeCloseTo(0.6);
    expect(sw.y + sw.height).toBeCloseTo(0.9);

    const se = resizeRect(base, 'se', 0.05, 0.05, 0.1, 0.08);
    expect(se.x).toBeCloseTo(0.2);
    expect(se.y).toBeCloseTo(0.2);
    expect(se.width).toBeCloseTo(0.1);
    expect(se.height).toBeCloseTo(0.08);
  });

  it('hit-tests selected corner handles first, then topmost active box', () => {
    const boxes: RedactionBox[] = [
      {
        id: 'b1',
        rect: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 },
        source: 'manual',
        active: true,
      },
      {
        id: 'b2',
        rect: { x: 0.3, y: 0.3, width: 0.4, height: 0.4 },
        source: 'manual',
        active: true,
      },
      {
        id: 'b3',
        rect: { x: 0.35, y: 0.35, width: 0.2, height: 0.2 },
        source: 'ocr',
        active: false,
      },
    ];

    // Overlapping center selects topmost active box (b2), ignoring inactive b3
    expect(hitTestBoxes(0.45, 0.45, boxes, null, 0.04, 0.04)).toEqual({
      kind: 'box',
      boxId: 'b2',
    });

    // Selected b1's SE corner at (0.6, 0.6) wins over b2's body
    expect(hitTestBoxes(0.59, 0.59, boxes, 'b1', 0.05, 0.05)).toEqual({
      kind: 'handle',
      boxId: 'b1',
      handle: 'se',
    });

    // Outside all boxes
    expect(hitTestBoxes(0.05, 0.05, boxes, 'b1', 0.04, 0.04)).toEqual({
      kind: 'none',
    });
  });
});
