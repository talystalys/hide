import {
  clampUnit,
  createBoxId,
  hitTestBoxes,
  moveRect,
  normalizeDragRect,
  resizeRect,
  type ResizeHandle,
} from '../core/redaction';
import type { NormalizedRect, RedactionBox, WorkingPhoto } from '../types';

export interface RedactionCanvasOptions {
  working: WorkingPhoto;
  boxes: readonly RedactionBox[];
  selectedId: string | null;
  ariaLabel?: string;
  onCommitBoxes: (nextBoxes: RedactionBox[], nextSelectedId: string | null) => void;
  onSelectChange: (nextSelectedId: string | null) => void;
  onToggleBox?: (boxId: string) => void;
}

export interface RedactionCanvasHandle {
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  update: (boxes: readonly RedactionBox[], selectedId: string | null) => void;
  destroy: () => void;
}

type DragState =
  | {
      kind: 'draw';
      pointerId: number;
      startX: number;
      startY: number;
      currentX: number;
      currentY: number;
    }
  | {
      kind: 'move';
      pointerId: number;
      boxId: string;
      startX: number;
      startY: number;
      originRect: NormalizedRect;
      previewRect: NormalizedRect;
      moved: boolean;
    }
  | {
      kind: 'resize';
      pointerId: number;
      boxId: string;
      handle: ResizeHandle;
      originRect: NormalizedRect;
      previewRect: NormalizedRect;
      moved: boolean;
    };

const HANDLE_HIT_RADIUS_CSS_PX = 22; // 44x44px touch target
const HANDLE_DRAW_SIZE_CSS_PX = 12;
const MIN_NEW_BOX_CSS_PX = 14;
const MIN_BOX_IMAGE_PX = 16;
const STAGE_PADDING_PX = 8;

function cloneBoxes(boxes: readonly RedactionBox[]): RedactionBox[] {
  return boxes.map((b) => ({
    ...b,
    rect: { ...b.rect },
  }));
}

export function createRedactionCanvas(
  options: RedactionCanvasOptions,
): RedactionCanvasHandle {
  const { working } = options;
  let boxes: RedactionBox[] = cloneBoxes(options.boxes);
  let selectedId: string | null = options.selectedId;
  let drag: DragState | null = null;
  let destroyed = false;

  const stage = document.createElement('div');
  stage.className = 'cover-stage';

  const canvas = document.createElement('canvas');
  canvas.className = 'cover-canvas';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    options.ariaLabel ??
      'Photo covering area. Drag to cover private details with solid black boxes.',
  );
  stage.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  let cssWidth = 300;
  let cssHeight = Math.round((300 * working.height) / Math.max(1, working.width));
  let dpr = 1;

  function computeDisplaySize(): void {
    const availW = Math.max(180, stage.clientWidth - STAGE_PADDING_PX * 2);
    const maxCssH = Math.max(200, Math.round(window.innerHeight * 0.5));
    const aspect = working.width / Math.max(1, working.height);

    let w = availW;
    let h = w / aspect;
    if (h > maxCssH) {
      h = maxCssH;
      w = h * aspect;
    }

    cssWidth = Math.max(120, Math.round(w));
    cssHeight = Math.max(80, Math.round(h));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
  }

  function render(): void {
    if (destroyed || !ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    // 1. Clean working photo base layer
    ctx.drawImage(working.canvas, 0, 0, cssWidth, cssHeight);

    // 2a. Inactive (kept) auto-detected suggestions — dashed amber + white outline
    for (const box of boxes) {
      if (box.active) continue;
      const x = box.rect.x * cssWidth;
      const y = box.rect.y * cssHeight;
      const w = box.rect.width * cssWidth;
      const h = box.rect.height * cssHeight;

      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);

      ctx.strokeStyle = '#C8710A';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }

    // 2b. Active solid redaction boxes
    for (const box of boxes) {
      if (!box.active) continue;
      let rect = box.rect;
      if (
        drag &&
        (drag.kind === 'move' || drag.kind === 'resize') &&
        drag.boxId === box.id
      ) {
        rect = drag.previewRect;
      }

      const x = rect.x * cssWidth;
      const y = rect.y * cssHeight;
      const w = rect.width * cssWidth;
      const h = rect.height * cssHeight;

      ctx.fillStyle = '#000000';
      ctx.globalAlpha = 1;
      ctx.fillRect(x, y, w, h);

      if (box.id === selectedId) {
        // High-contrast double ring so selection is visible on both light and dark pixels.
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);

        ctx.strokeStyle = '#0F5C5C';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
        ctx.restore();

        // Four square corner handles
        const half = HANDLE_DRAW_SIZE_CSS_PX / 2;
        const corners: ReadonlyArray<[number, number]> = [
          [x, y],
          [x + w, y],
          [x, y + h],
          [x + w, y + h],
        ];
        for (const [cx, cy] of corners) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(cx - half, cy - half, HANDLE_DRAW_SIZE_CSS_PX, HANDLE_DRAW_SIZE_CSS_PX);
          ctx.strokeStyle = '#0F5C5C';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(
            cx - half,
            cy - half,
            HANDLE_DRAW_SIZE_CSS_PX,
            HANDLE_DRAW_SIZE_CSS_PX,
          );
        }
      }
    }

    // 3. In-progress new box draft
    if (drag && drag.kind === 'draw') {
      const draft = normalizeDragRect(
        drag.startX,
        drag.startY,
        drag.currentX,
        drag.currentY,
      );
      const x = draft.x * cssWidth;
      const y = draft.y * cssHeight;
      const w = draft.width * cssWidth;
      const h = draft.height * cssHeight;

      if (w >= 2 && h >= 2) {
        ctx.fillStyle = '#000000';
        ctx.globalAlpha = 1;
        ctx.fillRect(x, y, w, h);

        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
    }
  }

  function pointerToNormalized(ev: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    return {
      x: clampUnit((ev.clientX - rect.left) / width),
      y: clampUnit((ev.clientY - rect.top) / height),
    };
  }

  function getMinBoxSize(): { minW: number; minH: number } {
    return {
      minW: Math.max(MIN_BOX_IMAGE_PX / Math.max(1, working.width), 0.025),
      minH: Math.max(MIN_BOX_IMAGE_PX / Math.max(1, working.height), 0.025),
    };
  }

  function handlePointerDown(ev: PointerEvent): void {
    if (destroyed || drag !== null) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    ev.preventDefault();
    canvas.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic tests.
    }

    const pt = pointerToNormalized(ev);
    const rect = canvas.getBoundingClientRect();
    const handleRadiusX = HANDLE_HIT_RADIUS_CSS_PX / Math.max(1, rect.width);
    const handleRadiusY = HANDLE_HIT_RADIUS_CSS_PX / Math.max(1, rect.height);

    const hit = hitTestBoxes(
      pt.x,
      pt.y,
      boxes,
      selectedId,
      handleRadiusX,
      handleRadiusY,
    );

    if (hit.kind === 'handle') {
      const box = boxes.find((b) => b.id === hit.boxId);
      if (box) {
        drag = {
          kind: 'resize',
          pointerId: ev.pointerId,
          boxId: box.id,
          handle: hit.handle,
          originRect: { ...box.rect },
          previewRect: { ...box.rect },
          moved: false,
        };
        render();
        return;
      }
    }

    if (hit.kind === 'box') {
      const box = boxes.find((b) => b.id === hit.boxId);
      if (box) {
        if (selectedId !== box.id) {
          selectedId = box.id;
          options.onSelectChange(selectedId);
        }
        drag = {
          kind: 'move',
          pointerId: ev.pointerId,
          boxId: box.id,
          startX: pt.x,
          startY: pt.y,
          originRect: { ...box.rect },
          previewRect: { ...box.rect },
          moved: false,
        };
        render();
        return;
      }
    }

    if (hit.kind === 'kept_box' && options.onToggleBox) {
      options.onToggleBox(hit.boxId);
      return;
    }

    // Starting a new drag on empty space
    if (selectedId !== null) {
      selectedId = null;
      options.onSelectChange(null);
    }
    drag = {
      kind: 'draw',
      pointerId: ev.pointerId,
      startX: pt.x,
      startY: pt.y,
      currentX: pt.x,
      currentY: pt.y,
    };
    render();
  }

  function handlePointerMove(ev: PointerEvent): void {
    if (destroyed || !drag || ev.pointerId !== drag.pointerId) return;
    ev.preventDefault();

    const pt = pointerToNormalized(ev);

    if (drag.kind === 'draw') {
      drag.currentX = pt.x;
      drag.currentY = pt.y;
    } else if (drag.kind === 'move') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (Math.abs(dx) * cssWidth >= 2 || Math.abs(dy) * cssHeight >= 2) {
        drag.moved = true;
      }
      drag.previewRect = moveRect(drag.originRect, dx, dy);
    } else {
      const { minW, minH } = getMinBoxSize();
      drag.moved = true;
      drag.previewRect = resizeRect(
        drag.originRect,
        drag.handle,
        pt.x,
        pt.y,
        minW,
        minH,
      );
    }

    render();
  }

  function finishPointer(ev: PointerEvent, cancelled: boolean): void {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const finished = drag;
    drag = null;

    try {
      if (canvas.hasPointerCapture(ev.pointerId)) {
        canvas.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore release errors.
    }

    if (cancelled) {
      render();
      return;
    }

    if (finished.kind === 'draw') {
      const draft = normalizeDragRect(
        finished.startX,
        finished.startY,
        finished.currentX,
        finished.currentY,
      );
      const minW = Math.max(
        MIN_NEW_BOX_CSS_PX / Math.max(1, cssWidth),
        MIN_BOX_IMAGE_PX / Math.max(1, working.width),
      );
      const minH = Math.max(
        MIN_NEW_BOX_CSS_PX / Math.max(1, cssHeight),
        MIN_BOX_IMAGE_PX / Math.max(1, working.height),
      );

      if (draft.width >= minW && draft.height >= minH) {
        const newBox: RedactionBox = {
          id: createBoxId(),
          rect: draft,
          source: 'manual',
          active: true,
        };
        const nextBoxes = [...cloneBoxes(boxes), newBox];
        boxes = nextBoxes;
        selectedId = newBox.id;
        render();
        options.onCommitBoxes(cloneBoxes(nextBoxes), selectedId);
        return;
      }
    } else if (finished.moved) {
      const nextBoxes = boxes.map((b) =>
        b.id === finished.boxId ? { ...b, rect: { ...finished.previewRect } } : b,
      );
      boxes = nextBoxes;
      selectedId = finished.boxId;
      render();
      options.onCommitBoxes(cloneBoxes(nextBoxes), selectedId);
      return;
    }

    render();
  }

  function handlePointerUp(ev: PointerEvent): void {
    finishPointer(ev, false);
  }

  function handlePointerCancel(ev: PointerEvent): void {
    finishPointer(ev, true);
  }

  function handleKeyDown(ev: KeyboardEvent): void {
    if (destroyed || !selectedId) return;

    if (ev.key === 'Escape') {
      ev.preventDefault();
      selectedId = null;
      options.onSelectChange(null);
      render();
      return;
    }

    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      const nextBoxes = boxes.filter((b) => b.id !== selectedId);
      boxes = nextBoxes;
      selectedId = null;
      render();
      options.onCommitBoxes(cloneBoxes(nextBoxes), null);
      return;
    }

    const step = ev.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (ev.key === 'ArrowLeft') dx = -step;
    else if (ev.key === 'ArrowRight') dx = step;
    else if (ev.key === 'ArrowUp') dy = -step;
    else if (ev.key === 'ArrowDown') dy = step;
    else return;

    ev.preventDefault();
    const nextBoxes = boxes.map((b) =>
      b.id === selectedId ? { ...b, rect: moveRect(b.rect, dx, dy) } : b,
    );
    boxes = nextBoxes;
    render();
    options.onCommitBoxes(cloneBoxes(nextBoxes), selectedId);
  }

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  canvas.addEventListener('keydown', handleKeyDown);

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (destroyed) return;
          computeDisplaySize();
          render();
        })
      : null;

  // Initial sizing after attached (or on next microtask if not yet in DOM)
  const initialMeasure = () => {
    if (destroyed) return;
    computeDisplaySize();
    render();
  };

  if (resizeObserver) {
    resizeObserver.observe(stage);
  }
  requestAnimationFrame(initialMeasure);

  return {
    element: stage,
    canvas,
    update(nextBoxes, nextSelectedId) {
      boxes = cloneBoxes(nextBoxes);
      selectedId = nextSelectedId;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerCancel);
      canvas.removeEventListener('keydown', handleKeyDown);
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
