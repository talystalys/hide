import { inspectJpegMetadata, isCleanJpegExport } from './exif';
import { burnRedactionsOntoCanvas } from './redaction';
import type {
  CleanPhotoResult,
  ExifOrientation,
  JpegMetadataReport,
  ModeExportProfile,
  PhotoMode,
  RedactionBox,
  WorkingPhoto,
} from '../types';

export const EXPORT_PROFILES: Record<PhotoMode, ModeExportProfile> = {
  document: {
    maxEdge: 1600,
    quality: 0.88,
    filename: 'hide-document-clean.jpg',
  },
  body: {
    maxEdge: 1280,
    quality: 0.85,
    filename: 'hide-photo-clean.jpg',
  },
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_DECODED_PIXELS = 64_000_000;
export const MAX_DECODED_EDGE = 16_384;

export interface CleanPhotoError extends Error {
  code:
    | 'INVALID_TYPE'
    | 'FILE_TOO_LARGE'
    | 'DECODE_FAILED'
    | 'ENCODE_FAILED'
    | 'METADATA_NOT_STRIPPED';
}

function makeError(
  code: CleanPhotoError['code'],
  message: string,
): CleanPhotoError {
  const err = new Error(message) as CleanPhotoError;
  err.code = code;
  return err;
}

/**
 * Encodes a valid 4x2 JPEG using the current browser and splices an APP1 EXIF
 * Orientation=6 (90 deg CW) segment right after SOI.
 * Avoids any hardcoded stub JPEG failing to decode in stricter decoders.
 */
async function buildOrientationProbeBlob(): Promise<Blob | null> {
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 4;
  probeCanvas.height = 2;
  const ctx = probeCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 4, 2);

  const baseBlob = await new Promise<Blob | null>((resolve) => {
    probeCanvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.9);
  });
  probeCanvas.width = 0;
  probeCanvas.height = 0;
  if (!baseBlob) return null;

  const base = new Uint8Array(await baseBlob.arrayBuffer());
  if (base.length < 4 || base[0] !== 0xff || base[1] !== 0xd8) {
    return null;
  }

  // APP1 Exif segment (big-endian TIFF, IFD0 Orientation = 6).
  // Payload after length bytes: 6 ("Exif\0\0") + 8 (TIFF header) + 2 (count) + 12 (entry) + 4 (nextIFD) = 32 bytes.
  const app1 = new Uint8Array([
    0xff, 0xe1, 0x00, 0x22, // APP1, length = 34 (2 + 32)
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    0x4d, 0x4d, // "MM" big-endian
    0x00, 0x2a, // TIFF magic
    0x00, 0x00, 0x00, 0x08, // IFD0 offset = 8
    0x00, 0x01, // 1 entry
    0x01, 0x12, // Orientation tag
    0x00, 0x03, // SHORT
    0x00, 0x00, 0x00, 0x01, // count = 1
    0x00, 0x06, 0x00, 0x00, // value = 6 (Rotate 90 CW)
    0x00, 0x00, 0x00, 0x00, // next IFD = 0
  ]);

  const out = new Uint8Array(2 + app1.length + (base.length - 2));
  out.set(base.subarray(0, 2), 0);
  out.set(app1, 2);
  out.set(base.subarray(2), 2 + app1.length);
  return new Blob([out.buffer as ArrayBuffer], { type: 'image/jpeg' });
}

let cachedAutoOrient: Promise<boolean> | null = null;

/**
 * Checks whether createImageBitmap auto-applies EXIF orientation in this browser.
 * Result is cached for the lifetime of the page.
 */
export function detectBrowserAutoOrient(): Promise<boolean> {
  if (cachedAutoOrient) return cachedAutoOrient;

  cachedAutoOrient = (async () => {
    if (typeof createImageBitmap !== 'function') {
      return false;
    }
    try {
      const probeBlob = await buildOrientationProbeBlob();
      if (!probeBlob) return false;
      const bitmap = await createImageBitmap(probeBlob);
      const autoOriented = bitmap.width === 2 && bitmap.height === 4;
      bitmap.close();
      return autoOriented;
    } catch {
      return false;
    }
  })();

  return cachedAutoOrient;
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose: () => void;
}

async function decodeImage(
  file: File,
): Promise<{ decoded: DecodedSource; usedImageBitmap: boolean }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        decoded: {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          dispose: () => bitmap.close(),
        },
        usedImageBitmap: true,
      };
    } catch {
      // Fall through to HTMLImageElement for browsers with partial ImageBitmap support.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(makeError('DECODE_FAILED', 'Could not open this image.'));
      el.src = url;
    });

    return {
      decoded: {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        dispose: () => {
          img.src = '';
          URL.revokeObjectURL(url);
        },
      },
      usedImageBitmap: false,
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function isSwappedOrientation(orientation: ExifOrientation): boolean {
  return orientation >= 5 && orientation <= 8;
}

function computeTargetDimensions(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function applyOrientationTransform(
  ctx: CanvasRenderingContext2D,
  orientation: ExifOrientation,
  outW: number,
  outH: number,
): void {
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, outW, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, outW, outH);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, outH);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, outW, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, outW, outH);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, outH);
      break;
    default:
      break;
  }
}

function encodeCanvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(makeError('ENCODE_FAILED', 'Could not create a clean photo copy.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

function hasAnyMetadata(report: JpegMetadataReport): boolean {
  return (
    report.hasExif ||
    report.hasGps ||
    report.hasXmp ||
    report.hasIptc ||
    report.hasComment ||
    report.hasUnknownApp ||
    report.hasTrailingData
  );
}

/**
 * Detects SVG/XML/HTML polyglot payloads even if renamed to .jpg with a spoofed image MIME type.
 */
function looksLikeMarkupPayload(bytes: Uint8Array): boolean {
  let start = 0;
  // Skip UTF-8 BOM if present.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  const end = Math.min(bytes.length, start + 256);
  let prefix = '';
  for (let i = start; i < end; i += 1) {
    const b = bytes[i] ?? 0;
    prefix += b >= 65 && b <= 90 ? String.fromCharCode(b + 32) : String.fromCharCode(b);
  }
  const trimmed = prefix.trimStart();
  return (
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html')
  );
}

/**
 * Stage 1: decodes an input photo once into a clean, upright, downscaled
 * in-memory canvas with no original file reference retained.
 * Never stores the original file and never logs filenames or image contents.
 */
export async function prepareWorkingPhoto(
  file: File,
  mode: PhotoMode,
  maxEdgeOverride?: number,
): Promise<WorkingPhoto> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    throw makeError('INVALID_TYPE', 'Please choose a photo file (JPG, PNG, or WebP).');
  }
  if (file.size === 0) {
    throw makeError('DECODE_FAILED', 'Could not open this image.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw makeError('FILE_TOO_LARGE', 'This photo file is too large for this browser.');
  }

  const profile = EXPORT_PROFILES[mode];
  const maxEdge = maxEdgeOverride ?? profile.maxEdge;

  // Read header metadata booleans + orientation only, sniff markup polyglots, and zero buffer immediately.
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  if (looksLikeMarkupPayload(rawBytes)) {
    rawBytes.fill(0);
    throw makeError('INVALID_TYPE', 'Please choose a photo file (JPG, PNG, or WebP).');
  }
  const originalReport = inspectJpegMetadata(rawBytes);
  rawBytes.fill(0);
  const orientation: ExifOrientation = originalReport.orientation;

  const [browserAutoOrients, { decoded, usedImageBitmap }] = await Promise.all([
    detectBrowserAutoOrient(),
    decodeImage(file),
  ]);

  if (decoded.width <= 0 || decoded.height <= 0) {
    decoded.dispose();
    throw makeError('DECODE_FAILED', 'Could not open this image.');
  }
  if (
    decoded.width > MAX_DECODED_EDGE ||
    decoded.height > MAX_DECODED_EDGE ||
    decoded.width * decoded.height > MAX_DECODED_PIXELS
  ) {
    decoded.dispose();
    throw makeError('FILE_TOO_LARGE', 'This photo file is too large for this browser.');
  }

  const canvas = document.createElement('canvas');
  try {
    const swapped = isSwappedOrientation(orientation);
    let shouldApplyTransform = false;

    if (orientation !== 1) {
      if (usedImageBitmap) {
        shouldApplyTransform = !browserAutoOrients;
      } else {
        shouldApplyTransform = !browserAutoOrients;
      }
    }

    const uprightSourceW =
      shouldApplyTransform && swapped ? decoded.height : decoded.width;
    const uprightSourceH =
      shouldApplyTransform && swapped ? decoded.width : decoded.height;

    const target = computeTargetDimensions(
      uprightSourceW,
      uprightSourceH,
      maxEdge,
    );

    canvas.width = target.width;
    canvas.height = target.height;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw makeError('ENCODE_FAILED', 'Your browser could not prepare the photo canvas.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (shouldApplyTransform) {
      ctx.save();
      applyOrientationTransform(ctx, orientation, target.width, target.height);
      const drawW = swapped ? target.height : target.width;
      const drawH = swapped ? target.width : target.height;
      ctx.drawImage(decoded.source, 0, 0, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(decoded.source, 0, 0, target.width, target.height);
    }

    // Release decoded bitmap immediately to reduce peak RAM on low-end phones.
    decoded.dispose();

    return {
      mode,
      canvas,
      width: target.width,
      height: target.height,
      originalHadMetadata: hasAnyMetadata(originalReport),
      originalHadGps: originalReport.hasGps,
      originalOrientation: orientation,
    };
  } catch (err) {
    decoded.dispose();
    canvas.width = 0;
    canvas.height = 0;
    throw err;
  }
}

/**
 * Stage 2: burns all active redaction boxes onto a fresh export canvas as solid
 * #000000 fills, encodes a clean JPEG with zero EXIF/GPS/XMP/IPTC/COM metadata,
 * releases the temporary export canvas immediately, and verifies the exported bytes.
 */
export async function exportRedactedPhoto(
  working: WorkingPhoto,
  boxes: readonly RedactionBox[],
  qualityOverride?: number,
): Promise<CleanPhotoResult> {
  const profile = EXPORT_PROFILES[working.mode];
  const quality = qualityOverride ?? profile.quality;
  const exportCanvas = burnRedactionsOntoCanvas(working.canvas, boxes);

  try {
    const cleanBlob = await encodeCanvasToJpeg(exportCanvas, quality);

    // Release temporary export canvas immediately.
    exportCanvas.width = 0;
    exportCanvas.height = 0;

    // Verify exported bytes contain zero EXIF/GPS/XMP/IPTC/COM/unknown APPn/trailing metadata.
    const exportBytes = new Uint8Array(await cleanBlob.arrayBuffer());
    const exportMetadata = inspectJpegMetadata(exportBytes);
    exportBytes.fill(0);
    if (!isCleanJpegExport(exportMetadata)) {
      throw makeError(
        'METADATA_NOT_STRIPPED',
        'Could not confirm that photo details were removed.',
      );
    }

    const objectUrl = URL.createObjectURL(cleanBlob);
    const redactionCount = boxes.reduce((count, b) => count + (b.active ? 1 : 0), 0);

    return {
      mode: working.mode,
      blob: cleanBlob,
      objectUrl,
      width: working.width,
      height: working.height,
      sizeBytes: cleanBlob.size,
      exportFilename: profile.filename,
      redactionCount,
      originalHadMetadata: working.originalHadMetadata,
      originalHadGps: working.originalHadGps,
      originalOrientation: working.originalOrientation,
      exportMetadata,
    };
  } catch (err) {
    exportCanvas.width = 0;
    exportCanvas.height = 0;
    throw err;
  }
}

export function disposeWorkingPhoto(working: WorkingPhoto | null): void {
  if (!working) return;
  working.canvas.width = 0;
  working.canvas.height = 0;
}

/**
 * Convenience single-shot clean export with zero redactions.
 */
export async function processCleanPhoto(
  file: File,
  mode: PhotoMode,
): Promise<CleanPhotoResult> {
  const working = await prepareWorkingPhoto(file, mode);
  try {
    return await exportRedactedPhoto(working, []);
  } finally {
    disposeWorkingPhoto(working);
  }
}

export function revokeCleanPhoto(photo: CleanPhotoResult | null): void {
  if (!photo) return;
  URL.revokeObjectURL(photo.objectUrl);
}
