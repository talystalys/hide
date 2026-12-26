import { getCopy } from './i18n.ts';
import {
  getClaritySharpnessDelta,
  type ClarityStrictness,
} from './settings.ts';
import type {
  ClarityIssueKind,
  ClarityMetrics,
  ClarityReport,
  Language,
  PhotoMode,
  WorkingPhoto,
} from '../types';

export const CLARITY_ANALYSIS_MAX_EDGE = 640;

const BLUR_RADIUS = 4; // 9-tap box re-blur (Crete et al., 2007)
const DENOISE_PASSES = 2; // 2x 3x3 Gaussian ~= 5x5 binomial pre-denoise
const BASE_NOISE_FLOOR = 3.0;
const IMMEARKER_NOISE_MULTIPLIER = 1.15;
const STRONG_EDGE_GRADIENT = 4.0;
const MIN_GLOBAL_EDGE_DENSITY = 0.012;

/**
 * Fast Immerkaer (1996) sensor-noise sigma estimator using the 3x3 Laplacian
 * kernel [1,-2,1; -2,4,-2; 1,-2,1]. Distinguishes clean sharp edges from
 * high-ISO phone camera grain in a single O(n) pass.
 */
function estimateImmerkaerSigma(
  luma: Float32Array,
  width: number,
  height: number,
): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    const r0 = (y - 1) * width;
    const r1 = y * width;
    const r2 = (y + 1) * width;
    for (let x = 1; x < width - 1; x += 1) {
      const m =
        (luma[r0 + x - 1] ?? 0) -
        2 * (luma[r0 + x] ?? 0) +
        (luma[r0 + x + 1] ?? 0) -
        2 * (luma[r1 + x - 1] ?? 0) +
        4 * (luma[r1 + x] ?? 0) -
        2 * (luma[r1 + x + 1] ?? 0) +
        (luma[r2 + x - 1] ?? 0) -
        2 * (luma[r2 + x] ?? 0) +
        (luma[r2 + x + 1] ?? 0);
      sum += Math.abs(m);
      count += 1;
    }
  }
  return count > 0 ? Math.sqrt(Math.PI / 2) * (sum / (6 * count)) : 0;
}

export interface DocumentClarityThresholds {
  minSharpness: number;
  minEdgeDensity: number;
  darkMeanMax: number;
  darkP90Max: number;
  darkRatioMin: number;
  brightMeanMin: number;
  brightWashMeanMin: number;
  brightP10Min: number;
  brightGlareRatioMin: number;
  brightGlareP10Min: number;
  brightGlareEdgeMax: number;
  brightLowRangeMax: number;
}

export interface BodyClarityThresholds {
  minSharpness: number;
  darkMeanMax: number;
  darkP90Max: number;
  darkRatioMin: number;
  brightMeanMin: number;
  brightRatioMin: number;
  brightP10Min: number;
  brightLowRangeMax: number;
}

export const CLARITY_THRESHOLDS: {
  document: DocumentClarityThresholds;
  body: BodyClarityThresholds;
} = {
  document: {
    minSharpness: 58,
    minEdgeDensity: 0.015,
    darkMeanMax: 85,
    darkP90Max: 115,
    darkRatioMin: 0.65,
    brightMeanMin: 246,
    brightWashMeanMin: 239,
    brightP10Min: 225,
    brightGlareRatioMin: 0.9,
    brightGlareP10Min: 210,
    brightGlareEdgeMax: 0.06,
    brightLowRangeMax: 28,
  },
  body: {
    minSharpness: 38,
    darkMeanMax: 50,
    darkP90Max: 82,
    darkRatioMin: 0.55,
    brightMeanMin: 222,
    brightRatioMin: 0.45,
    brightP10Min: 195,
    brightLowRangeMax: 45,
  },
};

function clamp01(value: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function computePercentile(hist: Uint32Array, total: number, q: number): number {
  const target = total * q;
  let cum = 0;
  for (let i = 0; i < 256; i += 1) {
    cum += hist[i] ?? 0;
    if (cum >= target) return i;
  }
  return 255;
}

/**
 * 3x3 Gaussian pre-denoise ([1,2,1; 2,4,2; 1,2,1] / 16) to suppress single-pixel
 * ISO grain and JPEG ringing before perceptual blur measurement.
 */
function gaussianDenoise3x3(
  src: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const dst = new Float32Array(src.length);
  dst.set(src);

  for (let y = 1; y < height - 1; y += 1) {
    const r0 = (y - 1) * width;
    const r1 = y * width;
    const r2 = (y + 1) * width;
    for (let x = 1; x < width - 1; x += 1) {
      const val =
        (src[r0 + x - 1] ?? 0) +
        2 * (src[r0 + x] ?? 0) +
        (src[r0 + x + 1] ?? 0) +
        2 * (src[r1 + x - 1] ?? 0) +
        4 * (src[r1 + x] ?? 0) +
        2 * (src[r1 + x + 1] ?? 0) +
        (src[r2 + x - 1] ?? 0) +
        2 * (src[r2 + x] ?? 0) +
        (src[r2 + x + 1] ?? 0);
      dst[r1 + x] = val * 0.0625;
    }
  }
  return dst;
}

/**
 * O(1)-per-pixel horizontal 1D box blur with clamped edges.
 */
function boxBlurHorizontal(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const dst = new Float32Array(src.length);
  const windowSize = 2 * radius + 1;
  const inv = 1 / windowSize;

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const cx = k < 0 ? 0 : k >= width ? width - 1 : k;
      sum += src[row + cx] ?? 0;
    }
    dst[row] = sum * inv;

    for (let x = 1; x < width; x += 1) {
      const outX = x - radius - 1;
      const inX = x + radius;
      const clampedOut = outX < 0 ? 0 : outX;
      const clampedIn = inX >= width ? width - 1 : inX;
      sum += (src[row + clampedIn] ?? 0) - (src[row + clampedOut] ?? 0);
      dst[row + x] = sum * inv;
    }
  }
  return dst;
}

/**
 * O(1)-per-pixel vertical 1D box blur with clamped edges.
 */
function boxBlurVertical(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const dst = new Float32Array(src.length);
  const windowSize = 2 * radius + 1;
  const inv = 1 / windowSize;

  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const cy = k < 0 ? 0 : k >= height ? height - 1 : k;
      sum += src[cy * width + x] ?? 0;
    }
    dst[x] = sum * inv;

    for (let y = 1; y < height; y += 1) {
      const outY = y - radius - 1;
      const inY = y + radius;
      const clampedOut = outY < 0 ? 0 : outY;
      const clampedIn = inY >= height ? height - 1 : inY;
      sum +=
        (src[clampedIn * width + x] ?? 0) - (src[clampedOut * width + x] ?? 0);
      dst[y * width + x] = sum * inv;
    }
  }
  return dst;
}

function getCenterRoi(
  width: number,
  height: number,
): { x0: number; x1: number; y0: number; y1: number } {
  const rx0 = Math.floor(width * 0.12);
  const rx1 = Math.ceil(width * 0.88);
  const ry0 = Math.floor(height * 0.12);
  const ry1 = Math.ceil(height * 0.88);
  if (rx1 - rx0 < 32 || ry1 - ry0 < 32) {
    return { x0: 0, x1: width, y0: 0, y1: height };
  }
  return { x0: rx0, x1: rx1, y0: ry0, y1: ry1 };
}

function measureCreteSharpness(
  plane: Float32Array,
  width: number,
  height: number,
  roi: { x0: number; x1: number; y0: number; y1: number },
  noiseFloor: number,
): { sharpnessScore: number; blurIndex: number; edgeDensity: number } {
  let denoised: Float32Array = plane;
  for (let pass = 0; pass < DENOISE_PASSES; pass += 1) {
    denoised = gaussianDenoise3x3(denoised, width, height);
  }
  const blurHPlane = boxBlurHorizontal(denoised, width, height, BLUR_RADIUS);
  const blurVPlane = boxBlurVertical(denoised, width, height, BLUR_RADIUS);

  const margin = BLUR_RADIUS + 1;
  const bx0 = Math.max(margin, roi.x0);
  const bx1 = Math.min(width - margin, roi.x1);
  const by0 = Math.max(margin, roi.y0);
  const by1 = Math.min(height - margin, roi.y1);

  let sFh = 0;
  let sVh = 0;
  let sFv = 0;
  let sVv = 0;
  let strongEdgeCount = 0;
  let sampleCount = 0;
  const edgeThreshold = Math.max(STRONG_EDGE_GRADIENT, noiseFloor);

  for (let y = by0; y < by1; y += 1) {
    const row = y * width;
    const rowUp = (y - 1) * width;
    for (let x = bx0; x < bx1; x += 1) {
      const idx = row + x;
      const dFh = Math.abs((denoised[idx] ?? 0) - (denoised[idx - 1] ?? 0));
      const dBh = Math.abs((blurHPlane[idx] ?? 0) - (blurHPlane[idx - 1] ?? 0));
      const dFv = Math.abs((denoised[idx] ?? 0) - (denoised[rowUp + x] ?? 0));
      const dBv = Math.abs((blurVPlane[idx] ?? 0) - (blurVPlane[rowUp + x] ?? 0));

      if (dFh >= noiseFloor) {
        sFh += dFh;
        const vH = dFh - dBh;
        if (vH > 0) sVh += vH;
      }

      if (dFv >= noiseFloor) {
        sFv += dFv;
        const vV = dFv - dBv;
        if (vV > 0) sVv += vV;
      }

      if (dFh >= edgeThreshold || dFv >= edgeThreshold) {
        strongEdgeCount += 1;
      }
      sampleCount += 1;
    }
  }

  const edgeDensity = sampleCount > 0 ? strongEdgeCount / sampleCount : 0;
  const blurH = sFh > 0 ? 1 - sVh / sFh : 1;
  const blurV = sFv > 0 ? 1 - sVv / sFv : 1;
  const blurIndex =
    edgeDensity < MIN_GLOBAL_EDGE_DENSITY ? 1 : clamp01(Math.max(blurH, blurV));
  const sharpnessScore = Math.round((1 - blurIndex) * 100);
  return { sharpnessScore, blurIndex, edgeDensity };
}

/**
 * Pure-TS perceptual blur (Crete et al., 2007) + 2-pass 3x3 Gaussian pre-denoise +
 * center-weighted exposure metering.
 *
 * Compared to naive Laplacian variance:
 * - Suppresses Android ISO noise & JPEG grain that otherwise fake sharpness.
 * - Normalizes gradient loss relative to original contrast, working on faint
 *   thermal receipts and low-contrast skin textures.
 * - Takes max(blurH, blurV) so directional hand-shake motion blur is caught.
 * - Meters exposure primarily on the center ROI so bright lamps or dark desks
 *   around the subject don't skew the decision.
 */
export function analyzeClarityFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mode: PhotoMode,
  strictness: ClarityStrictness = 'standard',
): ClarityReport {
  const minSharpnessTarget = Math.max(
    15,
    Math.min(85, CLARITY_THRESHOLDS[mode].minSharpness + getClaritySharpnessDelta(strictness)),
  );
  const pixelCount = Math.max(0, width * height);

  if (pixelCount === 0 || rgba.length < pixelCount * 4) {
    const emptyMetrics: ClarityMetrics = {
      sharpnessScore: 0,
      blurIndex: 1,
      edgeDensity: 0,
      meanLuma: 0,
      p10Luma: 0,
      p90Luma: 0,
      darkRatio: 0,
      brightRatio: 0,
      dynamicRange: 0,
      minSharpnessTarget,
    };
    return {
      mode,
      passed: false,
      issues: ['too_dark'],
      primaryIssue: 'too_dark',
      metrics: emptyMetrics,
    };
  }

  // 1. Rec. 709 luminance plane
  const luma = new Float32Array(pixelCount);
  let fullSum = 0;
  for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
    const y =
      0.2126 * (rgba[p] ?? 0) +
      0.7152 * (rgba[p + 1] ?? 0) +
      0.0722 * (rgba[p + 2] ?? 0);
    luma[i] = y;
    fullSum += y;
  }
  const fullMean = fullSum / pixelCount;

  // 2. Center-weighted exposure metering
  const roi = getCenterRoi(width, height);
  const hist = new Uint32Array(256);
  let roiSum = 0;
  let roiCount = 0;
  let darkCount = 0;
  let brightCount = 0;

  for (let y = roi.y0; y < roi.y1; y += 1) {
    const row = y * width;
    for (let x = roi.x0; x < roi.x1; x += 1) {
      const val = luma[row + x] ?? 0;
      roiSum += val;
      roiCount += 1;
      const bin = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      hist[bin] = (hist[bin] ?? 0) + 1;
      if (val < 40) darkCount += 1;
      if (val > 245) brightCount += 1;
    }
  }

  const centerMean = roiCount > 0 ? roiSum / roiCount : fullMean;
  const meanLuma = 0.75 * centerMean + 0.25 * fullMean;
  const p10Luma = computePercentile(hist, Math.max(1, roiCount), 0.1);
  const p90Luma = computePercentile(hist, Math.max(1, roiCount), 0.9);
  const dynamicRange = p90Luma - p10Luma;
  const darkRatio = roiCount > 0 ? darkCount / roiCount : 0;
  const brightRatio = roiCount > 0 ? brightCount / roiCount : 0;

  // 3. Adaptive sensor-noise floor (Immerkaer sigma) + 2-pass 3x3 Gaussian pre-denoise
  // -> 9-tap H/V re-blur (Crete et al., 2007).
  // For body photos, only apply the adaptive noise floor boost above baseline so
  // crisp high-ISO documents remain unaffected while grainy blurred skin is caught.
  const noiseSigma = mode === 'body' ? estimateImmerkaerSigma(luma, width, height) : 0;
  const adaptiveFloor = Math.max(BASE_NOISE_FLOOR, noiseSigma * IMMEARKER_NOISE_MULTIPLIER);

  let sharpness = measureCreteSharpness(luma, width, height, roi, adaptiveFloor);
  if (mode === 'body' && sharpness.edgeDensity < 0.03) {
    const rg = new Float32Array(pixelCount);
    for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
      rg[i] = 0.5 * ((rgba[p] ?? 0) - (rgba[p + 1] ?? 0));
    }
    const rgFloor = Math.max(BASE_NOISE_FLOOR, estimateImmerkaerSigma(rg, width, height) * IMMEARKER_NOISE_MULTIPLIER);
    const rgSharpness = measureCreteSharpness(rg, width, height, roi, rgFloor);
    if (rgSharpness.edgeDensity > sharpness.edgeDensity) {
      sharpness = rgSharpness;
    }
  }
  const { edgeDensity, blurIndex, sharpnessScore } = sharpness;

  const metrics: ClarityMetrics = {
    sharpnessScore,
    blurIndex,
    edgeDensity,
    meanLuma,
    p10Luma,
    p90Luma,
    darkRatio,
    brightRatio,
    dynamicRange,
    minSharpnessTarget,
  };

  let isTooDark = false;
  let isTooBright = false;
  let isBlurry = false;

  if (mode === 'document') {
    const t = CLARITY_THRESHOLDS.document;
    isTooDark =
      meanLuma < t.darkMeanMax ||
      p90Luma < t.darkP90Max ||
      darkRatio > t.darkRatioMin;
    isTooBright =
      edgeDensity < t.brightGlareEdgeMax &&
      ((meanLuma > t.brightMeanMin && p10Luma > t.brightP10Min) ||
        (meanLuma > t.brightWashMeanMin &&
          p10Luma > t.brightP10Min &&
          dynamicRange < t.brightLowRangeMax) ||
        (brightRatio > t.brightGlareRatioMin &&
          (p10Luma > t.brightGlareP10Min || dynamicRange < t.brightLowRangeMax)));
    isBlurry = sharpnessScore < minSharpnessTarget || edgeDensity < t.minEdgeDensity;
  } else {
    const t = CLARITY_THRESHOLDS.body;
    isTooDark =
      meanLuma < t.darkMeanMax ||
      (p90Luma < t.darkP90Max && darkRatio > t.darkRatioMin);
    isTooBright =
      meanLuma > t.brightMeanMin ||
      brightRatio > t.brightRatioMin ||
      (p10Luma > t.brightP10Min && dynamicRange < t.brightLowRangeMax);
    isBlurry = sharpnessScore < minSharpnessTarget;
  }

  // Prioritize lighting issues before blur: fixing light often eliminates shutter blur.
  const issues: ClarityIssueKind[] = [];
  if (isTooDark) issues.push('too_dark');
  if (isTooBright) issues.push('too_bright');
  if (isBlurry) issues.push('blurry');

  return {
    mode,
    passed: issues.length === 0,
    issues,
    primaryIssue: issues[0] ?? null,
    metrics,
  };
}

/**
 * Downscales the working photo onto a small analysis canvas (maxEdge 640 px),
 * computes clarity metrics, and immediately releases the temporary canvas.
 */
export function analyzeWorkingPhotoClarity(
  working: WorkingPhoto,
  strictness: ClarityStrictness = 'standard',
): ClarityReport {
  const longest = Math.max(working.width, working.height);
  const scale =
    longest > CLARITY_ANALYSIS_MAX_EDGE ? CLARITY_ANALYSIS_MAX_EDGE / longest : 1;
  const w = Math.max(1, Math.round(working.width * scale));
  const h = Math.max(1, Math.round(working.height * scale));

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = w;
  tempCanvas.height = h;
  try {
    const ctx = tempCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not check photo clarity.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(working.canvas, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    return analyzeClarityFromRgba(imgData.data, w, h, working.mode, strictness);
  } finally {
    tempCanvas.width = 0;
    tempCanvas.height = 0;
  }
}

export function getClarityIssueLabel(
  issue: ClarityIssueKind,
  lang: Language = 'en',
): string {
  return getCopy(lang).clarityIssueLabels[issue];
}

export function getClarityTip(
  mode: PhotoMode,
  issue: ClarityIssueKind,
  lang: Language = 'en',
): string {
  return getCopy(lang).clarityTips[mode][issue];
}
