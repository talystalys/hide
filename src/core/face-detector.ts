import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import { clampUnit, createBoxId } from './redaction';
import {
  getFaceScanConfig,
  type FaceScanDepth,
  type FaceSensitivity,
} from './settings';
import type { FaceDetectionBox, RedactionBox, WorkingPhoto } from '../types';

export const FACE_TIMEOUT_MS = 15_000;
export const FACE_ANALYSIS_MAX_EDGE = 640;
export const FACE_MIN_CONFIDENCE = 0.48;
export const FACE_TILE_MIN_CONFIDENCE = 0.55;
export const FACE_MEDIUM_TILE_MIN_CONFIDENCE = 0.55;
export const FACE_FINE_TILE_MIN_CONFIDENCE = 0.62;

const FACE_DETECTOR_MIN_CONFIDENCE = 0.45;
const FACE_MEDIUM_OVERLAP = 0.25;
const FACE_MEDIUM_MAX_EDGE = 384;
const FACE_FINE_MAX_EDGE = 320;
const FACE_MIN_ASPECT_RATIO = 0.55;
const FACE_MAX_ASPECT_RATIO = 1.85;
const FACE_NMS_IOU_THRESHOLD = 0.30;
const FACE_NMS_CONTAIN_THRESHOLD = 0.65;

export interface CandidateFaceDetection extends FaceDetectionBox {
  clipped?: boolean;
}

function boxOverlapStats(
  a: FaceDetectionBox,
  b: FaceDetectionBox,
): { iou: number; contain: number } {
  const ax1 = a.originX + a.width;
  const ay1 = a.originY + a.height;
  const bx1 = b.originX + b.width;
  const by1 = b.originY + b.height;
  const ix0 = Math.max(a.originX, b.originX);
  const iy0 = Math.max(a.originY, b.originY);
  const ix1 = Math.min(ax1, bx1);
  const iy1 = Math.min(ay1, by1);
  if (ix1 <= ix0 || iy1 <= iy0) return { iou: 0, contain: 0 };
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  const union = areaA + areaB - inter;
  const minArea = Math.min(areaA, areaB);
  return {
    iou: union > 0 ? inter / union : 0,
    contain: minArea > 0 ? inter / minArea : 0,
  };
}

/**
 * Removes duplicate/overlapping detections across multi-scale passes:
 * - Drops extreme sliver aspect ratios (< 0.55 or > 1.85).
 * - Prefers unclipped detections over boxes cut by an interior tile border.
 * - Suppresses candidates with IoU > 0.30 or containment > 0.65.
 */
export function deduplicateFaceDetections(
  detections: readonly CandidateFaceDetection[],
): FaceDetectionBox[] {
  const valid = detections.filter((d) => {
    if (d.width <= 0 || d.height <= 0) return false;
    const ar = d.width / d.height;
    return ar >= FACE_MIN_ASPECT_RATIO && ar <= FACE_MAX_ASPECT_RATIO;
  });

  const sorted = [...valid].sort((a, b) => {
    const aClip = Boolean(a.clipped);
    const bClip = Boolean(b.clipped);
    if (aClip !== bClip) return aClip ? 1 : -1;
    return b.score - a.score;
  });

  const kept: FaceDetectionBox[] = [];
  for (const det of sorted) {
    const overlaps = kept.some((existing) => {
      const { iou, contain } = boxOverlapStats(existing, det);
      return iou > FACE_NMS_IOU_THRESHOLD || contain > FACE_NMS_CONTAIN_THRESHOLD;
    });
    if (!overlaps) {
      kept.push({
        originX: det.originX,
        originY: det.originY,
        width: det.width,
        height: det.height,
        score: det.score,
      });
    }
  }
  return kept;
}

export interface FaceRunResult {
  status: 'done' | 'failed' | 'cancelled';
  boxes: RedactionBox[];
}

export interface RunFaceDetectionOptions {
  signal?: AbortSignal;
  depth?: FaceScanDepth;
  sensitivity?: FaceSensitivity;
  onProgress?: (progress: number) => void;
}

/**
 * Converts MediaPipe face detections into normalized, generously padded
 * redaction suggestion boxes sorted left-to-right.
 *
 * IMPORTANT: Every face box starts with `active: false` — Hide suggests
 * covering faces, NEVER forces it (e.g., if a doctor needs to see a facial rash).
 */
export function faceDetectionsToRedactionBoxes(
  detections: readonly FaceDetectionBox[],
  imageWidth: number,
  imageHeight: number,
): RedactionBox[] {
  if (imageWidth <= 0 || imageHeight <= 0 || detections.length === 0) {
    return [];
  }

  const valid = detections
    .filter(
      (d) =>
        d.width > 0 &&
        d.height > 0 &&
        d.score >= FACE_DETECTOR_MIN_CONFIDENCE,
    )
    .sort((a, b) =>
      Math.abs(a.originX - b.originX) > 1e-6
        ? a.originX - b.originX
        : a.originY - b.originY,
    );

  const invW = 1 / imageWidth;
  const invH = 1 / imageHeight;

  return valid.map((d, index) => {
    const padX = d.width * 0.12;
    const padTop = d.height * 0.18;
    const padBottom = d.height * 0.10;

    const x0 = clampUnit((d.originX - padX) * invW);
    const y0 = clampUnit((d.originY - padTop) * invH);
    const x1 = clampUnit((d.originX + d.width + padX) * invW);
    const y1 = clampUnit((d.originY + d.height + padBottom) * invH);

    return {
      id: createBoxId(),
      rect: {
        x: x0,
        y: y0,
        width: Math.max(0.02, x1 - x0),
        height: Math.max(0.02, y1 - y0),
      },
      source: 'face',
      active: false,
      label: valid.length === 1 ? 'Face' : `Face ${index + 1}`,
    };
  });
}

function hasWebGlSupport(): boolean {
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    const supported = Boolean(gl);
    probe.width = 0;
    probe.height = 0;
    return supported;
  } catch {
    return false;
  }
}

/**
 * Runs 100% self-hosted on-device face detection via MediaPipe Tasks Vision
 * using CPU WASM (avoids WebGL2 crashes on low-end Android phones).
 *
 * Uses a 3-pass multi-scale overlapping tile pyramid reusing one detector:
 * 1) Full-frame (1x1, maxEdge 640, minScore 0.48) for close-up/large faces.
 * 2) 2x2 overlapping tiles (overlap 0.25, maxEdge 384, minScore 0.55) for
 *    mid-distance faces and document ID headshots.
 * 3) Aspect-aware fine grid (3x3 / 3x2 / 2x3, overlap 0.30, maxEdge 320,
 *    minScore 0.62, maxTileFraction 0.65) for smaller background/group faces.
 *
 * - Loads WASM and BlazeFace `.tflite` strictly from same-origin `./vendor/mediapipe/`.
 * - Always closes the detector and zeros temporary analysis canvases in `finally`.
 * - Never logs image data or detection details.
 */
export async function runOnDeviceFaceDetection(
  working: WorkingPhoto,
  options: RunFaceDetectionOptions = {},
): Promise<FaceRunResult> {
  const { signal, depth = 'balanced', sensitivity = 'standard', onProgress } = options;
  const scanConfig = getFaceScanConfig(depth, sensitivity);
  if (signal?.aborted) {
    return { status: 'cancelled', boxes: [] };
  }
  // Avoid downloading ~9 MB of MediaPipe WASM on WebGL-less WebViews where image ingestion cannot run.
  if (!hasWebGlSupport()) {
    return { status: 'failed', boxes: [] };
  }

  let detector: FaceDetector | null = null;
  let timedOut = false;
  let aborted = false;
  let settled = false;

  const closeSafe = (): void => {
    const d = detector;
    detector = null;
    if (d) {
      try {
        d.close();
      } catch {
        // Ignore teardown errors.
      }
    }
  };

  const onAbort = (): void => {
    if (settled) return;
    aborted = true;
    closeSafe();
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  const timeoutHandle = window.setTimeout(() => {
    if (settled) return;
    timedOut = true;
    closeSafe();
  }, FACE_TIMEOUT_MS);

  try {
    const baseHref = window.location.href;
    const wasmRoot = new URL('./vendor/mediapipe/wasm', baseHref).href;
    const modelAssetPath = new URL(
      './vendor/mediapipe/blaze_face_short_range.tflite',
      baseHref,
    ).href;

    const vision = await FilesetResolver.forVisionTasks(wasmRoot);
    if (aborted || signal?.aborted) return { status: 'cancelled', boxes: [] };
    if (timedOut) return { status: 'failed', boxes: [] };

    const created = await FaceDetector.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: 'CPU',
      },
      runningMode: 'IMAGE',
      minDetectionConfidence: Math.min(0.40, scanConfig.fullMinScore),
    });

    if (aborted || signal?.aborted) {
      try {
        created.close();
      } catch {
        // Ignore.
      }
      return { status: 'cancelled', boxes: [] };
    }
    if (timedOut) {
      try {
        created.close();
      } catch {
        // Ignore.
      }
      return { status: 'failed', boxes: [] };
    }

    detector = created;

    const parsed: CandidateFaceDetection[] = [];
    const srcW = working.width;
    const srcH = working.height;
    const fineCols = srcH >= srcW * 1.45 ? 2 : 3;
    const fineRows = srcW >= srcH * 1.45 ? 2 : 3;
    const totalTiles = 1 + 4 + (scanConfig.runFinePass ? fineCols * fineRows : 0);
    let doneTiles = 0;

    const yieldToMain = (): Promise<void> =>
      new Promise((resolve) => window.setTimeout(resolve, 0));

    const runGridPass = async (
      cols: number,
      rows: number,
      overlap: number,
      maxEdge: number,
      minScore: number,
      maxTileFraction = 1.0,
    ): Promise<void> => {
      if (aborted || signal?.aborted || timedOut || !detector) return;
      const tileW =
        cols === 1 ? srcW : Math.max(1, Math.round(srcW / (cols - overlap * (cols - 1))));
      const tileH =
        rows === 1 ? srcH : Math.max(1, Math.round(srcH / (rows - overlap * (rows - 1))));
      const stepX = cols === 1 ? 0 : (srcW - tileW) / (cols - 1);
      const stepY = rows === 1 ? 0 : (srcH - tileH) / (rows - 1);
      const tileLong = Math.max(tileW, tileH);
      const tileScale = tileLong > maxEdge ? maxEdge / tileLong : 1;
      const scaledW = Math.max(1, Math.round(tileW * tileScale));
      const scaledH = Math.max(1, Math.round(tileH * tileScale));

      const tileCanvas = document.createElement('canvas');
      tileCanvas.width = scaledW;
      tileCanvas.height = scaledH;
      try {
        const tctx = tileCanvas.getContext('2d');
        if (!tctx) return;

        for (let r = 0; r < rows; r += 1) {
          for (let col = 0; col < cols; col += 1) {
            if (aborted || signal?.aborted || timedOut || !detector) return;
            const ox = Math.round(col * stepX);
            const oy = Math.round(r * stepY);
            tctx.fillStyle = '#FFFFFF';
            tctx.fillRect(0, 0, scaledW, scaledH);
            tctx.drawImage(
              working.canvas,
              ox,
              oy,
              tileW,
              tileH,
              0,
              0,
              scaledW,
              scaledH,
            );
            const passResult = detector.detect(tileCanvas);
            for (const det of passResult.detections ?? []) {
              const bb = det.boundingBox;
              if (!bb) continue;
              const score = det.categories?.[0]?.score ?? 0;
              if (score < minScore) continue;
              if (bb.width / scaledW > maxTileFraction || bb.height / scaledH > maxTileFraction) {
                continue;
              }
              const clippedLeft = ox > 0 && bb.originX <= 2;
              const clippedTop = oy > 0 && bb.originY <= 2;
              const clippedRight = ox + tileW < srcW && bb.originX + bb.width >= scaledW - 2;
              const clippedBottom = oy + tileH < srcH && bb.originY + bb.height >= scaledH - 2;
              parsed.push({
                originX: ox + bb.originX / tileScale,
                originY: oy + bb.originY / tileScale,
                width: bb.width / tileScale,
                height: bb.height / tileScale,
                score,
                clipped: clippedLeft || clippedTop || clippedRight || clippedBottom,
              });
            }
            doneTiles += 1;
            onProgress?.(Math.min(1, doneTiles / Math.max(1, totalTiles)));
          }
          // Yield after every tile row so touch/scroll stays responsive on low-end phones.
          await yieldToMain();
        }
      } finally {
        tileCanvas.width = 0;
        tileCanvas.height = 0;
      }
    };

    onProgress?.(0.05);

    // Pass 1: Full-frame (large close-up faces)
    await runGridPass(1, 1, 0, FACE_ANALYSIS_MAX_EDGE, scanConfig.fullMinScore);
    if (aborted || signal?.aborted) return { status: 'cancelled', boxes: [] };
    if (timedOut) return { status: 'failed', boxes: [] };

    // Pass 2: 2x2 overlapping tiles (mid-distance faces & document ID headshots)
    await runGridPass(2, 2, FACE_MEDIUM_OVERLAP, FACE_MEDIUM_MAX_EDGE, scanConfig.mediumMinScore);
    if (aborted || signal?.aborted) return { status: 'cancelled', boxes: [] };
    if (timedOut) return { status: 'failed', boxes: [] };

    // Pass 3: Aspect-aware fine grid (smaller background/group faces)
    if (scanConfig.runFinePass) {
      await runGridPass(
        fineCols,
        fineRows,
        scanConfig.fineOverlap,
        FACE_FINE_MAX_EDGE,
        scanConfig.fineMinScore,
        scanConfig.fineMaxTileFraction,
      );
    }

    settled = true;
    if (aborted || signal?.aborted) return { status: 'cancelled', boxes: [] };
    if (timedOut) return { status: 'failed', boxes: [] };

    const deduped = deduplicateFaceDetections(parsed);
    const boxes = faceDetectionsToRedactionBoxes(deduped, srcW, srcH);
    return { status: 'done', boxes };
  } catch {
    settled = true;
    if (aborted || signal?.aborted) {
      return { status: 'cancelled', boxes: [] };
    }
    return { status: 'failed', boxes: [] };
  } finally {
    settled = true;
    window.clearTimeout(timeoutHandle);
    signal?.removeEventListener('abort', onAbort);
    closeSafe();
  }
}
