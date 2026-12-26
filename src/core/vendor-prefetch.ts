import type { PhotoMode } from '../types';

const prefetchedUrls = new Set<string>();

// Minimal valid WebAssembly module containing a v128.const SIMD instruction.
const WASM_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

// Minimal valid WebAssembly module containing an i32x4.relaxed_trunc_f32x4_s instruction.
const WASM_RELAXED_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 25, 1, 23, 0, 253, 12, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 129, 2, 11,
]);

function supportsWasmSimd(): boolean {
  try {
    return typeof WebAssembly !== 'undefined' && WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

function supportsWasmRelaxedSimd(): boolean {
  try {
    if (!supportsWasmSimd()) return false;
    return WebAssembly.validate(WASM_RELAXED_SIMD_PROBE);
  } catch {
    return false;
  }
}

function isSaveDataEnabled(): boolean {
  try {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return conn?.saveData === true;
  } catch {
    return false;
  }
}

function getTesseractCoreFilename(): string {
  if (supportsWasmRelaxedSimd()) return 'tesseract-core-relaxedsimd-lstm.wasm.js';
  if (supportsWasmSimd()) return 'tesseract-core-simd-lstm.wasm.js';
  return 'tesseract-core-lstm.wasm.js';
}

function getMediaPipeWasmPrefix(): string {
  return supportsWasmSimd() ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
}

function getAssetsForMode(
  mode: PhotoMode,
  opts: { autoOcr: boolean; autoFace: boolean },
): string[] {
  const urls: string[] = [];
  if (mode === 'document' && opts.autoOcr) {
    urls.push(
      './vendor/tesseract/worker.min.js',
      `./vendor/tesseract/${getTesseractCoreFilename()}`,
      './vendor/tesseract/eng.traineddata.gz',
    );
  }
  if (opts.autoFace) {
    const mpPrefix = getMediaPipeWasmPrefix();
    urls.push(
      './vendor/mediapipe/blaze_face_short_range.tflite',
      `./vendor/mediapipe/wasm/${mpPrefix}.js`,
      `./vendor/mediapipe/wasm/${mpPrefix}.wasm`,
    );
  }
  return urls;
}

/**
 * Quietly warms the browser / Service Worker cache with ONLY the exact self-hosted
 * WASM and model binaries this device supports while the user is choosing or taking
 * a photo on Step 3.
 *
 * - Strictly same-origin URLs only (`./vendor/...`).
 * - Respects `navigator.connection.saveData`.
 * - Drains and discards response buffers immediately (zero retained RAM, zero storage APIs).
 * - Never throws or logs errors.
 */
export function prefetchVendorForMode(
  mode: PhotoMode,
  opts: { autoOcr: boolean; autoFace: boolean },
): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (isSaveDataEnabled()) return;

  const baseHref = window.location.href;
  const targets = getAssetsForMode(mode, opts)
    .map((rel) => new URL(rel, baseHref).href)
    .filter((href) => !prefetchedUrls.has(href));

  if (targets.length === 0) return;
  for (const href of targets) {
    prefetchedUrls.add(href);
  }

  void (async () => {
    for (const href of targets) {
      try {
        const res = await fetch(href, {
          credentials: 'same-origin',
          priority: 'low',
        } as RequestInit);
        if (res.ok) {
          // Consume stream so Service Worker finishes caching without retaining bytes in memory.
          await res.arrayBuffer();
        }
      } catch {
        // Offline or aborted prefetch is harmless; real scan handles failures cleanly.
        prefetchedUrls.delete(href);
      }
    }
  })();
}
