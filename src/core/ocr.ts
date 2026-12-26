import { createWorker, OEM, type Page as TessPage } from 'tesseract.js';
import { preprocessForOcr, unscaleOcrLines } from './ocr-preprocess';
import { detectPiiFromOcrLines } from './pii-detector';
import type { OcrLine, OcrWord, RedactionBox, WorkingPhoto } from '../types';

export const OCR_TIMEOUT_MS = 25_000;

export interface OcrProgress {
  stage: 'loading' | 'reading';
  /** 0..1 */
  progress: number;
}

export interface OcrRunResult {
  status: 'done' | 'failed' | 'cancelled';
  boxes: RedactionBox[];
}

export interface RunOcrOptions {
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

function extractOcrLines(data: TessPage): OcrLine[] {
  const lines: OcrLine[] = [];
  const blocks = data.blocks ?? [];
  for (const block of blocks) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        const words: OcrWord[] = (line.words ?? []).map((w) => ({
          text: w.text,
          confidence: w.confidence,
          bbox: {
            x0: w.bbox.x0,
            y0: w.bbox.y0,
            x1: w.bbox.x1,
            y1: w.bbox.y1,
          },
        }));
        lines.push({
          text: line.text,
          bbox: {
            x0: line.bbox.x0,
            y0: line.bbox.y0,
            x1: line.bbox.x1,
            y1: line.bbox.y1,
          },
          words,
        });
      }
    }
  }
  return lines;
}

/**
 * Runs 100% self-hosted on-device OCR via Tesseract.js inside a Web Worker.
 * - workerBlobURL: false, cacheMethod: 'none' (strict CSP, zero IndexedDB storage)
 * - Always terminates the worker in `finally` to keep RAM low on cheap Android devices
 * - Never logs image data or OCR text
 */
export async function runOnDeviceOcr(
  working: WorkingPhoto,
  options: RunOcrOptions = {},
): Promise<OcrRunResult> {
  const { signal, onProgress } = options;
  if (signal?.aborted) {
    return { status: 'cancelled', boxes: [] };
  }

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  let timedOut = false;
  let aborted = false;
  let settled = false;

  const terminateSafe = (): void => {
    const w = worker;
    worker = null;
    if (w) {
      w.terminate().catch(() => {
        // Ignore teardown errors.
      });
    }
  };

  const onAbort = (): void => {
    if (settled) return;
    aborted = true;
    terminateSafe();
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  const timeoutHandle = window.setTimeout(() => {
    if (settled) return;
    timedOut = true;
    terminateSafe();
  }, OCR_TIMEOUT_MS);

  try {
    onProgress?.({ stage: 'loading', progress: 0.05 });

    const baseHref = window.location.href;
    const workerPath = new URL('./vendor/tesseract/worker.min.js', baseHref).href;
    const corePath = new URL('./vendor/tesseract/', baseHref).href;
    const langPath = new URL('./vendor/tesseract/', baseHref).href;

    const prep = await preprocessForOcr(working);
    const imageBlob = prep.blob;
    if (aborted || signal?.aborted) {
      return { status: 'cancelled', boxes: [] };
    }
    if (timedOut) {
      return { status: 'failed', boxes: [] };
    }

    const createdWorker = await createWorker('eng', OEM.LSTM_ONLY, {
      workerPath,
      corePath,
      langPath,
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true,
      legacyCore: false,
      legacyLang: false,
      logger: (msg) => {
        if (settled || aborted || timedOut) return;
        const p = Math.max(0, Math.min(1, Number(msg.progress) || 0));
        if (msg.status === 'recognizing text') {
          onProgress?.({ stage: 'reading', progress: p });
        } else {
          onProgress?.({ stage: 'loading', progress: Math.min(0.95, p) });
        }
      },
      errorHandler: () => {
        // Suppress raw worker error logging to avoid leaking internals.
      },
    });

    if (aborted || signal?.aborted) {
      await createdWorker.terminate().catch(() => {});
      return { status: 'cancelled', boxes: [] };
    }
    if (timedOut) {
      await createdWorker.terminate().catch(() => {});
      return { status: 'failed', boxes: [] };
    }

    worker = createdWorker;
    onProgress?.({ stage: 'reading', progress: 0.05 });

    const result = await worker.recognize(imageBlob, {}, { blocks: true, text: false });
    settled = true;

    if (aborted || signal?.aborted) {
      return { status: 'cancelled', boxes: [] };
    }
    if (timedOut) {
      return { status: 'failed', boxes: [] };
    }

    const rawLines = extractOcrLines(result.data);
    const lines = unscaleOcrLines(
      rawLines,
      prep.scaleX,
      prep.scaleY,
      prep.deskewDeg,
      prep.prepWidth,
      prep.prepHeight,
    );
    const boxes = detectPiiFromOcrLines(lines, working.width, working.height);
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
    const w = worker;
    worker = null;
    if (w) {
      await w.terminate().catch(() => {});
    }
  }
}
