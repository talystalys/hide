import type { OcrLine, WorkingPhoto } from '../types';

export interface PreprocessedOcrInput {
  blob: Blob;
  /** Multiply OCR bbox coordinates by 1/scaleX (and 1/scaleY) to map back to working image space. */
  scaleX: number;
  scaleY: number;
  /** Clockwise skew angle in degrees that was removed before OCR (0 if none). */
  deskewDeg: number;
  prepWidth: number;
  prepHeight: number;
}

const TARGET_MIN_LONG_EDGE = 1100;
const TARGET_MAX_LONG_EDGE = 1400;
const BG_GRID_LONG_EDGE = 112;
const BG_BLUR_RADIUS = 3;
const SKEW_GRID_MAX_EDGE = 240;
const SKEW_MIN_ABS_DEG = 1.5;
const SKEW_MIN_SCORE_GAIN = 1.15;

function scoreProjectionAngle(
  weights: Float32Array,
  gw: number,
  gh: number,
  angleDeg: number,
): number {
  const rad = (angleDeg * Math.PI) / 180;
  const sinA = Math.sin(rad);
  const cosA = Math.cos(rad);
  const cx = (gw - 1) * 0.5;
  const cy = (gh - 1) * 0.5;
  const numBins = Math.ceil(Math.hypot(gw, gh)) + 2;
  const offset = numBins * 0.5;
  const bins = new Float64Array(numBins);

  for (let y = 0; y < gh; y += 1) {
    const dy = y - cy;
    const row = y * gw;
    for (let x = 0; x < gw; x += 1) {
      const w = weights[row + x] ?? 0;
      if (w <= 0) continue;
      // Project onto rotated Y axis (deskewing by -angleDeg aligns horizontal text lines).
      const ry = -(x - cx) * sinA + dy * cosA + offset;
      const bi = Math.floor(ry);
      if (bi >= 0 && bi < numBins) {
        bins[bi] = (bins[bi] ?? 0) + w;
      }
    }
  }

  let varianceSum = 0;
  for (let i = 0; i < numBins; i += 1) {
    const v = bins[i] ?? 0;
    varianceSum += v * v;
  }
  return varianceSum;
}

/**
 * Estimates dominant clockwise text-line skew in degrees (-10..+10) using
 * horizontal ink projection profile variance.
 * Returns 0 if the image is already upright, blank, or ambiguous.
 */
export function estimateDocumentSkewDeg(
  luma: Uint8Array,
  width: number,
  height: number,
): number {
  if (width < 40 || height < 40 || luma.length < width * height) return 0;

  // Crop 6% border so angled paper edges on dark tables don't dominate ink projection.
  const bx = Math.floor(width * 0.06);
  const by = Math.floor(height * 0.06);
  const cw = Math.max(1, width - bx * 2);
  const ch = Math.max(1, height - by * 2);
  const long = Math.max(cw, ch);
  const scale = long > SKEW_GRID_MAX_EDGE ? SKEW_GRID_MAX_EDGE / long : 1;
  const gw = Math.max(16, Math.round(cw * scale));
  const gh = Math.max(16, Math.round(ch * scale));

  const weights = new Float32Array(gw * gh);
  let totalWeight = 0;
  for (let y = 0; y < gh; y += 1) {
    const sy = Math.min(height - 1, by + Math.floor((y * ch) / gh));
    const sRow = sy * width;
    const dRow = y * gw;
    for (let x = 0; x < gw; x += 1) {
      const sx = Math.min(width - 1, bx + Math.floor((x * cw) / gw));
      const w = Math.max(0, 210 - (luma[sRow + sx] ?? 255));
      weights[dRow + x] = w;
      totalWeight += w;
    }
  }

  // Require meaningful ink presence before attempting rotation.
  if (totalWeight < gw * gh * 2.0) return 0;

  const zeroScore = scoreProjectionAngle(weights, gw, gh, 0);
  let bestAngle = 0;
  let bestScore = zeroScore;

  // Coarse search: -10..+10 deg in 1.0 deg steps
  for (let a = -10; a <= 10; a += 1) {
    if (a === 0) continue;
    const sc = scoreProjectionAngle(weights, gw, gh, a);
    if (sc > bestScore) {
      bestScore = sc;
      bestAngle = a;
    }
  }

  // Fine search: bestAngle +/- 1.2 deg in 0.3 deg steps
  const center = bestAngle;
  for (let d = -1.2; d <= 1.21; d += 0.3) {
    const a = +(center + d).toFixed(2);
    if (a < -10.5 || a > 10.5) continue;
    const sc = scoreProjectionAngle(weights, gw, gh, a);
    if (sc > bestScore) {
      bestScore = sc;
      bestAngle = a;
    }
  }

  if (Math.abs(bestAngle) < SKEW_MIN_ABS_DEG) return 0;
  if (zeroScore > 0 && bestScore < zeroScore * SKEW_MIN_SCORE_GAIN) return 0;
  return bestAngle;
}

function boxBlur2D(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const inv = 1 / (2 * radius + 1);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const cx = k < 0 ? 0 : k >= width ? width - 1 : k;
      sum += src[row + cx] ?? 0;
    }
    tmp[row] = sum * inv;
    for (let x = 1; x < width; x += 1) {
      const outX = Math.max(0, x - radius - 1);
      const inX = Math.min(width - 1, x + radius);
      sum += (src[row + inX] ?? 0) - (src[row + outX] ?? 0);
      tmp[row + x] = sum * inv;
    }
  }

  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const cy = k < 0 ? 0 : k >= height ? height - 1 : k;
      sum += tmp[cy * width + x] ?? 0;
    }
    dst[x] = sum * inv;
    for (let y = 1; y < height; y += 1) {
      const outY = Math.max(0, y - radius - 1);
      const inY = Math.min(height - 1, y + radius);
      sum += (tmp[inY * width + x] ?? 0) - (tmp[outY * width + x] ?? 0);
      dst[y * width + x] = sum * inv;
    }
  }
  return dst;
}

/**
 * Estimates a smooth low-frequency illumination surface via morphological-like
 * upper-percentile downsampling (brightest pixels per cell = paper background,
 * unaffected by dark text strokes!), then box-blurs it.
 */
function estimateBackgroundSurface(
  luma: Uint8Array,
  width: number,
  height: number,
): { grid: Float32Array; gw: number; gh: number } {
  const longest = Math.max(width, height);
  const scale = longest > BG_GRID_LONG_EDGE ? BG_GRID_LONG_EDGE / longest : 1;
  const gw = Math.max(8, Math.round(width * scale));
  const gh = Math.max(8, Math.round(height * scale));
  const raw = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy += 1) {
    const y0 = Math.floor((gy * height) / gh);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / gh));
    for (let gx = 0; gx < gw; gx += 1) {
      const x0 = Math.floor((gx * width) / gw);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / gw));
      // Use max/near-max brightness in the cell so text ink does not darken the paper surface.
      let max1 = 0;
      let max2 = 0;
      for (let y = y0; y < y1; y += 2) {
        const row = y * width;
        for (let x = x0; x < x1; x += 2) {
          const v = luma[row + x] ?? 0;
          if (v >= max1) {
            max2 = max1;
            max1 = v;
          } else if (v > max2) {
            max2 = v;
          }
        }
      }
      raw[gy * gw + gx] = max2 > 0 ? max2 : max1;
    }
  }

  const smoothed = boxBlur2D(raw, gw, gh, BG_BLUR_RADIUS);
  return { grid: smoothed, gw, gh };
}

function sampleBilinear(
  grid: Float32Array,
  gw: number,
  gh: number,
  u: number,
  v: number,
): number {
  const x = Math.max(0, Math.min(gw - 1, u * (gw - 1)));
  const y = Math.max(0, Math.min(gh - 1, v * (gh - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(gw - 1, x0 + 1);
  const y1 = Math.min(gh - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;

  const v00 = grid[y0 * gw + x0] ?? 200;
  const v10 = grid[y0 * gw + x1] ?? 200;
  const v01 = grid[y1 * gw + x0] ?? 200;
  const v11 = grid[y1 * gw + x1] ?? 200;

  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}

/**
 * Prepares a temporary illumination-normalized grayscale PNG Blob for Tesseract OCR.
 * - NEVER mutates `working.canvas` or the exported clean image.
 * - Eliminates uneven indoor shadows & warm yellow tints so local text stays readable.
 * - Upscales small low-res screenshots (< 1100 px long edge) for cleaner LSTM recognition.
 * - Releases the temporary canvas immediately after encoding.
 */
export async function preprocessForOcr(
  working: WorkingPhoto,
): Promise<PreprocessedOcrInput> {
  const longest = Math.max(working.width, working.height);
  const scaleFactor =
    longest < TARGET_MIN_LONG_EDGE
      ? TARGET_MIN_LONG_EDGE / longest
      : longest > TARGET_MAX_LONG_EDGE
        ? TARGET_MAX_LONG_EDGE / longest
        : 1;
  const outW = Math.max(1, Math.round(working.width * scaleFactor));
  const outH = Math.max(1, Math.round(working.height * scaleFactor));

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = outW;
  tempCanvas.height = outH;
  let deskewCanvas: HTMLCanvasElement | null = null;
  let luma: Uint8Array | null = null;
  let norm: Uint8Array | null = null;
  let stretchedGray: Uint8Array | null = null;

  try {
    const ctx = tempCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not prepare image for text check.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(working.canvas, 0, 0, outW, outH);

    const imgData = ctx.getImageData(0, 0, outW, outH);
    const data = imgData.data;
    const pixelCount = outW * outH;
    luma = new Uint8Array(pixelCount);

    for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
      const y =
        0.2126 * (data[p] ?? 0) +
        0.7152 * (data[p + 1] ?? 0) +
        0.0722 * (data[p + 2] ?? 0);
      luma[i] = y < 0 ? 0 : y > 255 ? 255 : Math.round(y);
    }

    // Divide out smooth background illumination surface so shadows & creases vanish.
    const bg = estimateBackgroundSurface(luma, outW, outH);
    norm = new Uint8Array(pixelCount);
    const hist = new Uint32Array(256);

    for (let y = 0; y < outH; y += 1) {
      const v = outH > 1 ? y / (outH - 1) : 0;
      const row = y * outW;
      for (let x = 0; x < outW; x += 1) {
        const u = outW > 1 ? x / (outW - 1) : 0;
        const localBg = Math.max(32, sampleBilinear(bg.grid, bg.gw, bg.gh, u, v));
        const val = Math.min(255, Math.max(0, Math.round(((luma[row + x] ?? 0) / localBg) * 242)));
        norm[row + x] = val;
        hist[val] = (hist[val] ?? 0) + 1;
      }
    }

    // Percentile contrast stretch (p1..p85 -> 0..255) with a minimum span floor so
    // dark wooden desk grain and light card guilloche noise aren't amplified into fake text.
    const findPct = (q: number): number => {
      const target = pixelCount * q;
      let cum = 0;
      for (let i = 0; i < 256; i += 1) {
        cum += hist[i] ?? 0;
        if (cum >= target) return i;
      }
      return 255;
    };

    const low = findPct(0.01);
    const high = Math.max(low + 36, Math.min(238, findPct(0.85)));
    const span = high - low;
    stretchedGray = new Uint8Array(pixelCount);

    if (span >= 36) {
      for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
        const raw = norm[i] ?? 255;
        let stretched = ((raw - low) / span) * 255;
        // Softly snap near-background pixels (> 228) to clean white to suppress grain/guilloche.
        if (stretched >= 228) stretched = 255;
        else if (stretched < 0) stretched = 0;
        const g = Math.round(stretched);
        stretchedGray[i] = g;
        data[p] = g;
        data[p + 1] = g;
        data[p + 2] = g;
        data[p + 3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);
    } else {
      stretchedGray.set(norm);
    }

    const skewDeg = estimateDocumentSkewDeg(stretchedGray, outW, outH);
    let encodeCanvas = tempCanvas;

    if (skewDeg !== 0) {
      deskewCanvas = document.createElement('canvas');
      deskewCanvas.width = outW;
      deskewCanvas.height = outH;
      const dctx = deskewCanvas.getContext('2d');
      if (dctx) {
        dctx.fillStyle = '#FFFFFF';
        dctx.fillRect(0, 0, outW, outH);
        dctx.translate(outW * 0.5, outH * 0.5);
        dctx.rotate((-skewDeg * Math.PI) / 180);
        dctx.drawImage(tempCanvas, -outW * 0.5, -outH * 0.5);
        tempCanvas.width = 0;
        tempCanvas.height = 0;
        encodeCanvas = deskewCanvas;
      }
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      encodeCanvas.toBlob(
        (b) => {
          if (!b || b.size === 0) {
            reject(new Error('Could not encode text check image.'));
            return;
          }
          resolve(b);
        },
        'image/jpeg',
        0.94,
      );
    });

    return {
      blob,
      scaleX: outW / Math.max(1, working.width),
      scaleY: outH / Math.max(1, working.height),
      deskewDeg: encodeCanvas === deskewCanvas ? skewDeg : 0,
      prepWidth: outW,
      prepHeight: outH,
    };
  } finally {
    luma?.fill(0);
    norm?.fill(0);
    stretchedGray?.fill(0);
    tempCanvas.width = 0;
    tempCanvas.height = 0;
    if (deskewCanvas) {
      deskewCanvas.width = 0;
      deskewCanvas.height = 0;
    }
  }
}

function unrotateBBox(
  bbox: { x0: number; y0: number; x1: number; y1: number },
  deskewDeg: number,
  prepWidth: number,
  prepHeight: number,
): { x0: number; y0: number; x1: number; y1: number } {
  if (deskewDeg === 0 || prepWidth <= 0 || prepHeight <= 0) return bbox;
  const rad = (deskewDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = prepWidth * 0.5;
  const cy = prepHeight * 0.5;
  const corners: ReadonlyArray<[number, number]> = [
    [bbox.x0, bbox.y0],
    [bbox.x1, bbox.y0],
    [bbox.x1, bbox.y1],
    [bbox.x0, bbox.y1],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of corners) {
    const dx = x - cx;
    const dy = y - cy;
    const rx = cx + dx * cosA - dy * sinA;
    const ry = cy + dx * sinA + dy * cosA;
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx > maxX) maxX = rx;
    if (ry > maxY) maxY = ry;
  }
  return {
    x0: Math.max(0, Math.min(prepWidth, minX)),
    y0: Math.max(0, Math.min(prepHeight, minY)),
    x1: Math.max(0, Math.min(prepWidth, maxX)),
    y1: Math.max(0, Math.min(prepHeight, maxY)),
  };
}

export function unscaleOcrLines(
  lines: readonly OcrLine[],
  scaleX: number,
  scaleY: number,
  deskewDeg = 0,
  prepWidth = 0,
  prepHeight = 0,
): OcrLine[] {
  const needsScale = Math.abs(scaleX - 1) >= 0.001 || Math.abs(scaleY - 1) >= 0.001;
  if (!needsScale && deskewDeg === 0) {
    return [...lines];
  }
  const invX = 1 / Math.max(0.01, scaleX);
  const invY = 1 / Math.max(0.01, scaleY);
  const mapBox = (b: { x0: number; y0: number; x1: number; y1: number }) => {
    const r = unrotateBBox(b, deskewDeg, prepWidth, prepHeight);
    return {
      x0: r.x0 * invX,
      y0: r.y0 * invY,
      x1: r.x1 * invX,
      y1: r.y1 * invY,
    };
  };
  return lines.map((line) => ({
    text: line.text,
    bbox: mapBox(line.bbox),
    words: line.words.map((w) => ({
      text: w.text,
      confidence: w.confidence,
      bbox: mapBox(w.bbox),
    })),
  }));
}
