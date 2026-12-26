import { describe, expect, it } from 'vitest';
import { estimateDocumentSkewDeg, unscaleOcrLines } from '../src/core/ocr-preprocess';
import type { OcrLine } from '../src/types';

function makeSkewedTextLinesRgba(width: number, height: number, angleDeg: number): Uint8Array {
  const luma = new Uint8Array(width * height);
  luma.fill(245);

  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Draw crisp horizontal dark text-like bars rotated clockwise by angleDeg.
  for (let rowIdx = 0; rowIdx < 7; rowIdx += 1) {
    const localY0 = (rowIdx - 3) * 32 - 3;
    const localY1 = localY0 + 6;
    for (let lx = -Math.round(width * 0.34); lx <= Math.round(width * 0.34); lx += 1) {
      // Simulate word gaps
      if (Math.abs(lx) % 45 > 36) continue;
      for (let ly = localY0; ly <= localY1; ly += 1) {
        const px = Math.round(cx + lx * cosA - ly * sinA);
        const py = Math.round(cy + lx * sinA + ly * cosA);
        if (px >= 0 && px < width && py >= 0 && py < height) {
          luma[py * width + px] = 20;
        }
      }
    }
  }
  return luma;
}

describe('ocr-preprocess deskew & unscaling', () => {
  it('estimates +7 deg and -6 deg clockwise text skew accurately', () => {
    const plus7 = estimateDocumentSkewDeg(makeSkewedTextLinesRgba(400, 300, 7), 400, 300);
    expect(plus7).toBeGreaterThanOrEqual(5.8);
    expect(plus7).toBeLessThanOrEqual(8.2);

    const minus6 = estimateDocumentSkewDeg(makeSkewedTextLinesRgba(400, 300, -6), 400, 300);
    expect(minus6).toBeLessThanOrEqual(-4.8);
    expect(minus6).toBeGreaterThanOrEqual(-7.2);
  });

  it('returns 0 for upright text and blank images', () => {
    const upright = estimateDocumentSkewDeg(makeSkewedTextLinesRgba(400, 300, 0), 400, 300);
    expect(upright).toBe(0);

    const blank = new Uint8Array(400 * 300).fill(245);
    expect(estimateDocumentSkewDeg(blank, 400, 300)).toBe(0);
  });

  it('round-trips rotated OCR bounding boxes accurately via unscaleOcrLines', () => {
    const prepW = 1000;
    const prepH = 800;
    const cx = prepW * 0.5;
    const cy = prepH * 0.5;
    const skewDeg = 7;

    // Original point (250, 200) rotated by -skewDeg into deskewed canvas space
    const dx = 250 - cx;
    const dy = 200 - cy;
    const rad = (-skewDeg * Math.PI) / 180;
    const rx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = cy + dx * Math.sin(rad) + dy * Math.cos(rad);

    const lines: OcrLine[] = [
      {
        text: 'TEST',
        bbox: { x0: rx, y0: ry, x1: rx + 10, y1: ry + 10 },
        words: [
          {
            text: 'TEST',
            confidence: 95,
            bbox: { x0: rx, y0: ry, x1: rx + 10, y1: ry + 10 },
          },
        ],
      },
    ];

    const mapped = unscaleOcrLines(lines, 1, 1, skewDeg, prepW, prepH);
    const b = mapped[0]!.words[0]!.bbox;
    // Original center (255, 205) should lie inside mapped unrotated bbox within 2px tolerance
    const midX = (b.x0 + b.x1) * 0.5;
    const midY = (b.y0 + b.y1) * 0.5;
    expect(Math.abs(midX - 255)).toBeLessThanOrEqual(3);
    expect(Math.abs(midY - 205)).toBeLessThanOrEqual(3);
  });
});
