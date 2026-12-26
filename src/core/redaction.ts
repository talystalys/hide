import type { NormalizedRect, PixelRect, RedactionBox } from '../types';

export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

export type HitResult =
  | { kind: 'handle'; boxId: string; handle: ResizeHandle }
  | { kind: 'box'; boxId: string }
  | { kind: 'kept_box'; boxId: string }
  | { kind: 'none' };

let boxIdCounter = 0;

/**
 * Generates an opaque, non-PII identifier for a redaction box.
 */
export function createBoxId(): string {
  boxIdCounter += 1;
  let randHex: string;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    randHex = (buf[0] ?? 0).toString(16).padStart(8, '0');
  } else {
    randHex = boxIdCounter.toString(16).padStart(8, '0');
  }
  return `r-${boxIdCounter}-${randHex}`;
}

export function clampUnit(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Converts two drag endpoints (in any direction) into a clamped normalized rectangle.
 */
export function normalizeDragRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): NormalizedRect {
  const ax = clampUnit(x1);
  const ay = clampUnit(y1);
  const bx = clampUnit(x2);
  const by = clampUnit(y2);
  const x = Math.min(ax, bx);
  const y = Math.min(ay, by);
  return {
    x,
    y,
    width: Math.max(0, Math.max(ax, bx) - x),
    height: Math.max(0, Math.max(ay, by) - y),
  };
}

/**
 * Converts a normalized [0, 1] rectangle into integer image pixel coordinates
 * using outward rounding (floor on top-left, ceil on bottom-right) so covers
 * never shrink by 1 pixel and expose text edges.
 */
export function toImagePixelRect(
  rect: NormalizedRect,
  imageWidth: number,
  imageHeight: number,
): PixelRect {
  const x0 = Math.max(0, Math.min(imageWidth, Math.floor(rect.x * imageWidth)));
  const y0 = Math.max(0, Math.min(imageHeight, Math.floor(rect.y * imageHeight)));
  const x1 = Math.max(
    x0,
    Math.min(imageWidth, Math.ceil((rect.x + rect.width) * imageWidth)),
  );
  const y1 = Math.max(
    y0,
    Math.min(imageHeight, Math.ceil((rect.y + rect.height) * imageHeight)),
  );
  return {
    x: x0,
    y: y0,
    width: x1 - x0,
    height: y1 - y0,
  };
}

/**
 * Moves a normalized rectangle by (dx, dy), clamping strictly within [0, 1]
 * while preserving width and height.
 */
export function moveRect(rect: NormalizedRect, dx: number, dy: number): NormalizedRect {
  const w = Math.min(1, Math.max(0, rect.width));
  const h = Math.min(1, Math.max(0, rect.height));
  const maxX = Math.max(0, 1 - w);
  const maxY = Math.max(0, 1 - h);
  const x = Math.min(maxX, Math.max(0, rect.x + dx));
  const y = Math.min(maxY, Math.max(0, rect.y + dy));
  return { x, y, width: w, height: h };
}

/**
 * Resizes a normalized rectangle by dragging one corner handle while keeping
 * the opposite corner anchored, enforcing minimum dimensions and [0, 1] bounds.
 */
export function resizeRect(
  rect: NormalizedRect,
  handle: ResizeHandle,
  targetX: number,
  targetY: number,
  minW: number,
  minH: number,
): NormalizedRect {
  const safeMinW = Math.min(1, Math.max(0.001, minW));
  const safeMinH = Math.min(1, Math.max(0.001, minH));
  const tx = clampUnit(targetX);
  const ty = clampUnit(targetY);

  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  if (handle === 'nw' || handle === 'sw') {
    left = Math.min(tx, right - safeMinW);
    left = Math.max(0, left);
  } else {
    right = Math.max(tx, left + safeMinW);
    right = Math.min(1, right);
  }

  if (handle === 'nw' || handle === 'ne') {
    top = Math.min(ty, bottom - safeMinH);
    top = Math.max(0, top);
  } else {
    bottom = Math.max(ty, top + safeMinH);
    bottom = Math.min(1, bottom);
  }

  return {
    x: left,
    y: top,
    width: Math.max(safeMinW, right - left),
    height: Math.max(safeMinH, bottom - top),
  };
}

function getHandlePoints(
  rect: NormalizedRect,
): ReadonlyArray<{ handle: ResizeHandle; x: number; y: number }> {
  return [
    { handle: 'nw', x: rect.x, y: rect.y },
    { handle: 'ne', x: rect.x + rect.width, y: rect.y },
    { handle: 'sw', x: rect.x, y: rect.y + rect.height },
    { handle: 'se', x: rect.x + rect.width, y: rect.y + rect.height },
  ];
}

/**
 * Hit-tests a normalized pointer position against active redaction boxes.
 * Prioritizes the selected box's corner handles, then active boxes from
 * topmost (last in array) to bottommost.
 */
export function hitTestBoxes(
  nx: number,
  ny: number,
  boxes: readonly RedactionBox[],
  selectedId: string | null,
  handleRadiusX: number,
  handleRadiusY: number,
): HitResult {
  if (selectedId) {
    const selected = boxes.find((b) => b.id === selectedId && b.active);
    if (selected) {
      let bestHandle: ResizeHandle | null = null;
      let bestDistSq = Infinity;
      for (const pt of getHandlePoints(selected.rect)) {
        const dx = nx - pt.x;
        const dy = ny - pt.y;
        if (Math.abs(dx) <= handleRadiusX && Math.abs(dy) <= handleRadiusY) {
          // Normalized distance so elliptical radii on non-square canvases feel uniform.
          const ndx = handleRadiusX > 0 ? dx / handleRadiusX : dx;
          const ndy = handleRadiusY > 0 ? dy / handleRadiusY : dy;
          const distSq = ndx * ndx + ndy * ndy;
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestHandle = pt.handle;
          }
        }
      }
      if (bestHandle) {
        return { kind: 'handle', boxId: selected.id, handle: bestHandle };
      }
    }
  }

  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i];
    if (!box || !box.active) continue;
    const { x, y, width, height } = box.rect;
    if (nx >= x && nx <= x + width && ny >= y && ny <= y + height) {
      return { kind: 'box', boxId: box.id };
    }
  }

  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i];
    if (!box || box.active) continue;
    const { x, y, width, height } = box.rect;
    if (nx >= x && nx <= x + width && ny >= y && ny <= y + height) {
      return { kind: 'kept_box', boxId: box.id };
    }
  }

  return { kind: 'none' };
}

/**
 * Copies the clean working image onto a new opaque canvas and burns every active
 * redaction box directly into the pixels as solid #000000 (RGB 0,0,0, alpha 255).
 * No blur, no pixelation, no reversible overlay.
 */
export function burnRedactionsOntoCanvas(
  sourceCanvas: HTMLCanvasElement,
  boxes: readonly RedactionBox[],
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;

  const ctx = out.getContext('2d', { alpha: false });
  if (!ctx) {
    out.width = 0;
    out.height = 0;
    throw new Error('Your browser could not prepare the export canvas.');
  }

  ctx.globalAlpha = 1;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);

  ctx.fillStyle = '#000000';
  ctx.globalAlpha = 1;
  for (const box of boxes) {
    if (!box.active) continue;
    const px = toImagePixelRect(box.rect, out.width, out.height);
    if (px.width > 0 && px.height > 0) {
      ctx.fillRect(px.x, px.y, px.width, px.height);
    }
  }

  return out;
}
