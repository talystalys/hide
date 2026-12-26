import { describe, expect, it } from 'vitest';
import { detectPiiFromOcrLines } from '../src/core/pii-detector';
import type { OcrLine, OcrWord } from '../src/types';

function makeLine(text: string, lineIndex: number, imageWidth = 1000): OcrLine {
  const y0 = 60 + lineIndex * 50;
  const y1 = y0 + 28;
  const tokens = text.split(/\s+/).filter(Boolean);
  let x = 60;
  const stepX = Math.max(12, Math.floor((imageWidth - 120) / Math.max(1, text.length)));
  const words: OcrWord[] = tokens.map((tok) => {
    const wWidth = tok.length * stepX;
    const word: OcrWord = {
      text: tok,
      confidence: 92,
      bbox: { x0: x, y0, x1: x + wWidth, y1 },
    };
    x += wWidth + stepX;
    return word;
  });
  return {
    text,
    bbox: {
      x0: 60,
      y0,
      x1: x,
      y1,
    },
    words,
  };
}

describe('detectPiiFromOcrLines', () => {
  it('detects Philippine mobile numbers in local, spaced, and +63 formats', () => {
    const lines = [
      makeLine('Contact: 0917-555-0199', 0),
      makeLine('Backup: +63 918 444 2211', 1),
      makeLine('Alt 639191234567', 2),
      makeLine('Landline: (02) 8123-4567', 3),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes.filter((b) => b.piiKind === 'phone').length).toBe(4);
    for (const b of boxes) {
      expect(b.source).toBe('ocr');
      expect(b.active).toBe(true);
      // Never store raw matched PII text in the box object.
      expect(JSON.stringify(b)).not.toContain('0917');
      expect(JSON.stringify(b)).not.toContain('918');
    }
  });

  it('detects email addresses including OCR spaces around @', () => {
    const lines = [
      makeLine('Email: juan.cruz@example.ph', 0),
      makeLine('Send to maria @ clinic.ph', 1),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes.filter((b) => b.piiKind === 'email').length).toBe(2);
    expect(JSON.stringify(boxes)).not.toContain('example.ph');
  });

  it('detects standalone PH IDs and labeled IDs without mislabeling clinical numbers', () => {
    const lines = [
      makeLine('PhilHealth: 12-345678901-2', 0),
      makeLine('TIN: 123-456-789-000', 1),
      makeLine('SSS: 34-1234567-8', 2),
      makeLine('PSN: 1234-5678-9012-3456', 3),
      makeLine('MRN: H-994821', 4),
      makeLine('Hemoglobin: 13.8 g/dL   WBC: 6.4', 5),
      makeLine('BP: 120/80 mmHg   Platelets: 240 K/uL', 6),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes.filter((b) => b.piiKind === 'id_number').length).toBe(5);
  });

  it('detects labeled Name in English and Filipino and stops at the next label', () => {
    const lines = [
      makeLine('Patient Name: JUAN DELA CRUZ   Age: 34   Sex: M', 0),
      makeLine('Pangalan: Maria Santos   Edad: 29', 1),
      makeLine('Patient ID: 123456', 2),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    const names = boxes.filter((b) => b.piiKind === 'name');
    expect(names.length).toBe(2);
    // Patient ID line must be classified as id_number, not name
    expect(boxes.some((b) => b.piiKind === 'id_number')).toBe(true);
    // Verify Name box stops before "Age: 34" (doesn't cover the full line width)
    const first = names[0]!;
    expect(first.rect.x + first.rect.width).toBeLessThan(0.75);
  });

  it('detects standalone label with value on the next line', () => {
    const lines = [
      makeLine('Patient Name:', 0),
      makeLine('ROSA MENDOZA REYES', 1),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    const names = boxes.filter((b) => b.piiKind === 'name');
    expect(names.length).toBe(1);
    // Box should cover line 1 (y ~ 110..138 -> ~0.18..0.23), not line 0
    expect(names[0]!.rect.y).toBeGreaterThan(0.15);
  });

  it('detects wrapped 2-line Philippine address and Filipino Tirahan label', () => {
    const lines = [
      makeLine('Address: 45 Mabini St., Brgy. San Isidro', 0),
      makeLine('Quezon City, Metro Manila 1100', 1),
      makeLine('Tirahan: 12 Rizal Ave, Makati City', 2),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    const addrs = boxes.filter((b) => b.piiKind === 'address');
    expect(addrs.length).toBe(2);
    // First address box should span both line 0 and line 1 vertically
    expect(addrs[0]!.rect.height).toBeGreaterThan(0.1);
  });

  it('detects birth dates in English and Filipino while ignoring clinical report dates', () => {
    const lines = [
      makeLine('Date of Birth: 04/12/1990', 0),
      makeLine('Kapanganakan: 1985-08-22', 1),
      makeLine('Petsa ng Kapanganakan: Mayo 12, 1988', 2),
      makeLine('Report Date: 2026-12-20', 3),
      makeLine('Collection Date: 2026-12-19', 4),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    const dobs = boxes.filter((b) => b.piiKind === 'birth_date');
    expect(dobs.length).toBe(3);
  });

  it('detects stacked uppercase labels even without trailing colons', () => {
    const lines = [
      makeLine('PATIENT NAME', 0),
      makeLine('SANTOS, JOSE R.', 1),
      makeLine('DATE OF BIRTH', 2),
      makeLine('1992-07-19', 3),
      makeLine('SSS NO.', 4),
      makeLine('34-5678901-2', 5),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes.some((b) => b.piiKind === 'name')).toBe(true);
    expect(boxes.some((b) => b.piiKind === 'birth_date')).toBe(true);
    expect(boxes.some((b) => b.piiKind === 'id_number')).toBe(true);
  });

  it('tolerates OCR digit confusions (O->0, I->1) in phone numbers and IDs', () => {
    const lines = [
      makeLine('Mobile: O917-555-O199', 0),
      makeLine('PhilHealth: 12-3456789O1-2', 1),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes.filter((b) => b.piiKind === 'phone').length).toBe(1);
    expect(boxes.filter((b) => b.piiKind === 'id_number').length).toBe(1);
  });

  it('splits multi-column headers at wide horizontal gaps to preserve Age/Sex', () => {
    const words: OcrWord[] = [
      { text: 'Patient', confidence: 95, bbox: { x0: 60, y0: 100, x1: 140, y1: 128 } },
      { text: 'Name:', confidence: 95, bbox: { x0: 150, y0: 100, x1: 220, y1: 128 } },
      { text: 'ROSA', confidence: 95, bbox: { x0: 230, y0: 100, x1: 300, y1: 128 } },
      { text: 'MENDOZA', confidence: 95, bbox: { x0: 310, y0: 100, x1: 420, y1: 128 } },
      // Wide gap across columns (420 -> 780 = 360 px)
      { text: 'Aqe:', confidence: 80, bbox: { x0: 780, y0: 100, x1: 830, y1: 128 } },
      { text: '42', confidence: 90, bbox: { x0: 840, y0: 100, x1: 870, y1: 128 } },
    ];
    const lines: OcrLine[] = [
      { text: 'Patient Name: ROSA MENDOZA Aqe: 42', bbox: { x0: 60, y0: 100, x1: 870, y1: 128 }, words },
    ];
    const boxes = detectPiiFromOcrLines(lines, 1200, 800);
    expect(boxes.length).toBe(1);
    expect(boxes[0]!.piiKind).toBe('name');
    // Must end well before x=780 (780/1200 = 0.65)
    expect(boxes[0]!.rect.x + boxes[0]!.rect.width).toBeLessThan(0.5);
  });

  it('preserves doctor/clinic headers and prescription dosages', () => {
    const lines = [
      makeLine('St. Luke Synthetic Clinic', 0),
      makeLine('Dr. Elena Cruz, MD', 1),
      makeLine('Rx Amoxicillin 500mg #21', 2),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes).toEqual([]);
  });

  it('flags space-separated PH IDs, OSCA/PWD/CRN/HMO labels, Px:, CP No.:, D.0.B:, and glare-garbled labeled phones', () => {
    const lines = [
      makeLine('PhilHealth: 14 223344556 7', 0),
      makeLine('OSCA ID: 901122', 1),
      makeLine('PWD ID: 2026-441209', 2),
      makeLine('CRN: 0111 2345678 9', 3),
      makeLine('HMO Card No.: M-882211', 4),
      makeLine('Px: SOFIA GARCIA', 5),
      makeLine('CP No.: 0917 55* 0164', 6),
      makeLine('D.0.B: 11/05/1994', 7),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 900);
    expect(boxes.filter((b) => b.piiKind === 'id_number').length).toBe(5);
    expect(boxes.filter((b) => b.piiKind === 'name').length).toBe(1);
    expect(boxes.filter((b) => b.piiKind === 'phone').length).toBe(1);
    expect(boxes.filter((b) => b.piiKind === 'birth_date').length).toBe(1);
  });

  it('does not flag free prose containing "px" without punctuation separator or clinical decimals', () => {
    const lines = [
      makeLine('px seen for routine checkup', 0),
      makeLine('Creatinine: 0.60 - 1.20 mg/dL', 1),
    ];
    const boxes = detectPiiFromOcrLines(lines, 1000, 600);
    expect(boxes).toEqual([]);
  });

  it('bounds adversarial long email lines (ReDoS guard) and excessive line counts', () => {
    const adversarial = `${'a'.repeat(5000)}@${'b'.repeat(5000)}`;
    const t0 = performance.now();
    const boxes1 = detectPiiFromOcrLines([makeLine(adversarial, 0)], 1000, 600);
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(50);
    expect(boxes1).toEqual([]);

    const manyLines = Array.from({ length: 600 }, (_, i) =>
      makeLine(`Hemoglobin: 13.${i % 10} g/dL`, i),
    );
    const boxes2 = detectPiiFromOcrLines(manyLines, 1000, 20_000);
    expect(boxes2).toEqual([]);
  });
});
