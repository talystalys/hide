import { describe, expect, it } from 'vitest';
import {
  analyzeClarityFromRgba,
  getClarityIssueLabel,
  getClarityTip,
} from '../src/core/clarity';

function createRgba(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixelFn(x, y);
      const i = (y * width + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function addIsoNoise(src: Uint8ClampedArray, amp: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  let seed = 20261224;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < out.length; i += 4) {
    const n = Math.round(rand() * amp);
    out[i] = Math.max(0, Math.min(255, (out[i] ?? 0) + n));
    out[i + 1] = Math.max(0, Math.min(255, (out[i + 1] ?? 0) + n));
    out[i + 2] = Math.max(0, Math.min(255, (out[i + 2] ?? 0) + n));
  }
  return out;
}

function boxBlur(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  rx: number,
  ry = rx,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = -ry; dy <= ry; dy += 1) {
        const yy = Math.min(height - 1, Math.max(0, y + dy));
        for (let dx = -rx; dx <= rx; dx += 1) {
          const xx = Math.min(width - 1, Math.max(0, x + dx));
          const idx = (yy * width + xx) * 4;
          r += src[idx] ?? 0;
          g += src[idx + 1] ?? 0;
          b += src[idx + 2] ?? 0;
          count += 1;
        }
      }
      const o = (y * width + x) * 4;
      out[o] = Math.round(r / count);
      out[o + 1] = Math.round(g / count);
      out[o + 2] = Math.round(b / count);
      out[o + 3] = 255;
    }
  }
  return out;
}

function makeDocumentGrid(
  width = 240,
  height = 180,
  ink: [number, number, number] = [20, 20, 20],
  paper: [number, number, number] = [245, 245, 243],
): Uint8ClampedArray {
  return createRgba(width, height, (x, y) => {
    const inTextBand = y >= 32 && y <= 148 && y % 14 < 6;
    const stroke = x >= 24 && x <= width - 24 && x % 8 < 3;
    if (inTextBand && stroke) return ink;
    return paper;
  });
}

describe('analyzeClarityFromRgba (Crete perceptual blur + center exposure)', () => {
  it('passes a sharp white medical document without false too_bright', () => {
    const report = analyzeClarityFromRgba(makeDocumentGrid(), 240, 180, 'document');
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.metrics.sharpnessScore).toBeGreaterThanOrEqual(58);
  });

  it('passes a faint low-contrast thermal receipt', () => {
    const faint = makeDocumentGrid(240, 180, [138, 138, 138], [236, 236, 232]);
    const report = analyzeClarityFromRgba(faint, 240, 180, 'document');
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it('flags a blurred document even with heavy simulated ISO grain added after blur', () => {
    const blurred = boxBlur(boxBlur(makeDocumentGrid(), 240, 180, 4), 240, 180, 4);
    const noisyBlurred = addIsoNoise(blurred, 14);
    const report = analyzeClarityFromRgba(noisyBlurred, 240, 180, 'document');
    expect(report.passed).toBe(false);
    expect(report.issues).toContain('blurry');
    expect(getClarityIssueLabel('blurry')).toBe('Looks blurry');
  });

  it('flags horizontal motion blur on a document', () => {
    const motion = boxBlur(boxBlur(makeDocumentGrid(), 240, 180, 6, 0), 240, 180, 6, 0);
    const report = analyzeClarityFromRgba(motion, 240, 180, 'document');
    expect(report.passed).toBe(false);
    expect(report.issues).toContain('blurry');
  });

  it('passes a sharp document surrounded by a dark desk border', () => {
    const doc = createRgba(240, 180, (x, y) => {
      const inDoc = x >= 24 && x < 216 && y >= 18 && y < 162;
      if (!inDoc) return [15, 15, 15];
      const inTextBand = y >= 40 && y <= 140 && y % 14 < 6;
      const stroke = x >= 44 && x <= 196 && x % 8 < 3;
      if (inTextBand && stroke) return [20, 20, 20];
      return [240, 240, 238];
    });
    const report = analyzeClarityFromRgba(doc, 240, 180, 'document');
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it('flags a dark document as too_dark and prioritizes lighting before blur', () => {
    const dark = createRgba(240, 180, () => [30, 30, 30]);
    const report = analyzeClarityFromRgba(dark, 240, 180, 'document');
    expect(report.passed).toBe(false);
    expect(report.issues).toContain('too_dark');
    expect(report.primaryIssue).toBe('too_dark');
  });

  it('flags an overexposed glare-washed document as too_bright', () => {
    const washed = createRgba(240, 180, (x, y) => {
      if (x % 24 === 0 && y % 24 === 0) return [236, 236, 236];
      return [253, 253, 253];
    });
    const report = analyzeClarityFromRgba(washed, 240, 180, 'document');
    expect(report.passed).toBe(false);
    expect(report.issues).toContain('too_bright');
  });

  it('passes a sharp medium-deep brown skin-tone body photo', () => {
    const skin = createRgba(240, 180, (x, y) => {
      const inPatch = x >= 60 && x <= 180 && y >= 45 && y <= 135;
      if (inPatch && (x % 16 < 6) && (y % 16 < 6)) {
        return [165, 76, 58];
      }
      return [125, 82, 58];
    });
    const report = analyzeClarityFromRgba(skin, 240, 180, 'body');
    expect(report.passed).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it('uses stricter sharpness for documents than body photos on soft-focus texture', () => {
    // Soft texture whose perceptual sharpness lands between body (38) and document (58).
    const base = createRgba(240, 180, (x, y) => {
      const inBand = y >= 36 && y <= 144 && y % 18 < 9;
      const stroke = x >= 30 && x <= 210 && x % 14 < 7;
      if (inBand && stroke) return [90, 62, 48];
      return [195, 175, 160];
    });
    const softened = boxBlur(base, 240, 180, 1);

    const bodyReport = analyzeClarityFromRgba(softened, 240, 180, 'body');
    const docReport = analyzeClarityFromRgba(softened, 240, 180, 'document');

    expect(bodyReport.metrics.sharpnessScore).toBeGreaterThanOrEqual(38);
    expect(bodyReport.metrics.sharpnessScore).toBeLessThan(58);
    expect(bodyReport.passed).toBe(true);
    expect(docReport.passed).toBe(false);
    expect(docReport.issues).toContain('blurry');
  });

  it('flags blurry + grainy, very dark, and overexposed body photos', () => {
    const bodyBase = createRgba(240, 180, (x, y) => {
      const inPatch = x >= 60 && x <= 180 && y >= 45 && y <= 135;
      if (inPatch && (x % 16 < 6) && (y % 16 < 6)) return [165, 76, 58];
      return [125, 82, 58];
    });
    const blurryBody = addIsoNoise(boxBlur(boxBlur(bodyBase, 240, 180, 5), 240, 180, 5), 14);
    expect(analyzeClarityFromRgba(blurryBody, 240, 180, 'body').issues).toContain(
      'blurry',
    );

    const darkBody = createRgba(240, 180, () => [20, 14, 12]);
    expect(analyzeClarityFromRgba(darkBody, 240, 180, 'body').issues).toContain(
      'too_dark',
    );

    const brightBody = createRgba(240, 180, () => [246, 244, 240]);
    expect(analyzeClarityFromRgba(brightBody, 240, 180, 'body').issues).toContain(
      'too_bright',
    );
  });

  it('flags flash-washed bright low-contrast documents without false-flagging crisp sparse white docs', () => {
    // Flash-washed document: high mean luma (~242), high p10 (~233), low range (~16), faint edges
    const washed = createRgba(240, 180, (x, y) => {
      const faintBar = y >= 78 && y <= 84 && x >= 50 && x <= 190 && x % 14 < 4;
      if (faintBar) return [226, 226, 226];
      return [242, 242, 242];
    });
    const washedReport = analyzeClarityFromRgba(washed, 240, 180, 'document');
    expect(washedReport.metrics.meanLuma).toBeGreaterThan(239);
    expect(washedReport.metrics.p10Luma).toBeGreaterThan(225);
    expect(washedReport.metrics.edgeDensity).toBeLessThan(0.06);
    expect(washedReport.issues).toContain('too_bright');

    // Crisp sparse white prescription: pure #FFFFFF background with sharp black strokes (luma ~ 247.8)
    const sparse = createRgba(240, 180, (x, y) => {
      const stroke =
        (y >= 50 && y <= 51 || y >= 61 && y <= 62 || y >= 84 && y <= 85 || y >= 95 && y <= 96) &&
        x >= 40 &&
        x <= 200 &&
        x % 6 < 4;
      if (stroke) return [18, 18, 18];
      return [255, 255, 255];
    });
    const sparseReport = analyzeClarityFromRgba(sparse, 240, 180, 'document');
    expect(sparseReport.metrics.meanLuma).toBeGreaterThan(246);
    expect(sparseReport.issues).not.toContain('too_bright');
    expect(sparseReport.passed).toBe(true);
  });

  it('returns plain, jargon-free tips for every mode and issue', () => {
    const modes = ['body', 'document'] as const;
    const issues = ['too_dark', 'too_bright', 'blurry'] as const;
    for (const mode of modes) {
      for (const issue of issues) {
        const tip = getClarityTip(mode, issue);
        expect(tip.length).toBeGreaterThan(20);
        const lower = tip.toLowerCase();
        expect(lower).not.toContain('laplacian');
        expect(lower).not.toContain('histogram');
        expect(lower).not.toContain('crete');
        expect(lower).not.toMatch(/\bsafe\b/);
      }
    }
  });
});
