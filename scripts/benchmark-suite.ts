import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { analyzeClarityFromRgba } from '../src/core/clarity.ts';
import type { ClarityIssueKind, PhotoMode, PiiKind } from '../src/types.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;

interface ClarityCase {
  id: string;
  mode: PhotoMode;
  expect: 'clear' | ClarityIssueKind | 'blurry_or_bright' | 'dark_or_blurry';
}

const CLARITY_CASES: readonly ClarityCase[] = [
  // 12 Document cases
  { id: 'doc-sharp-daylight', mode: 'document', expect: 'clear' },
  { id: 'doc-sharp-indoor-shadow', mode: 'document', expect: 'clear' },
  { id: 'doc-sharp-faint-receipt', mode: 'document', expect: 'clear' },
  { id: 'doc-sharp-sparse-rx', mode: 'document', expect: 'clear' },
  { id: 'doc-sharp-dark-table', mode: 'document', expect: 'clear' },
  { id: 'doc-blur-mild-2.5px', mode: 'document', expect: 'blurry' },
  { id: 'doc-blur-heavy-4px-noisy', mode: 'document', expect: 'blurry' },
  { id: 'doc-motion-horizontal', mode: 'document', expect: 'blurry' },
  { id: 'doc-motion-diagonal', mode: 'document', expect: 'blurry' },
  { id: 'doc-too-dark', mode: 'document', expect: 'too_dark' },
  { id: 'doc-too-bright-glare', mode: 'document', expect: 'too_bright' },
  { id: 'doc-blank-wall', mode: 'document', expect: 'blurry_or_bright' },
  { id: 'doc-sharp-angled-4deg', mode: 'document', expect: 'clear' },
  { id: 'doc-blur-mild-2px-smallfont', mode: 'document', expect: 'blurry' },
  { id: 'doc-sharp-ultra-sparse-white', mode: 'document', expect: 'clear' },
  // 14 Body cases
  { id: 'body-fair-sharp', mode: 'body', expect: 'clear' },
  { id: 'body-moreno-sharp', mode: 'body', expect: 'clear' },
  { id: 'body-deepbrown-sharp', mode: 'body', expect: 'clear' },
  { id: 'body-bokeh-macro', mode: 'body', expect: 'clear' },
  { id: 'body-dark-room-bg', mode: 'body', expect: 'clear' },
  { id: 'body-blur-3.5px-noisy', mode: 'body', expect: 'blurry' },
  { id: 'body-motion-shake', mode: 'body', expect: 'blurry' },
  { id: 'body-too-dark', mode: 'body', expect: 'too_dark' },
  { id: 'body-too-bright-flash', mode: 'body', expect: 'too_bright' },
  { id: 'body-finger-over-lens', mode: 'body', expect: 'dark_or_blurry' },
  { id: 'body-soft-low-contrast-sharp', mode: 'body', expect: 'clear' },
  { id: 'body-blur-heavy-6px', mode: 'body', expect: 'blurry' },
  { id: 'body-sharp-eye-closeup', mode: 'body', expect: 'clear' },
  { id: 'body-sharp-indoor-dim', mode: 'body', expect: 'clear' },
];

interface OcrExpectation {
  kind: PiiKind;
  /** Sample point inside the secret VALUE text (normalized 0..1) that MUST become pure black. */
  probeX: number;
  probeY: number;
}

interface OcrCase {
  id: string;
  expected: OcrExpectation[];
  /** Clinical points that should NOT be covered (normalized 0..1). */
  preserveProbes: Array<{ label: string; x: number; y: number }>;
  /** For negative control: expect 0 boxes. */
  expectZero?: boolean;
}

const OCR_CASES: readonly OcrCase[] = [
  {
    id: 'ocr-standard-lab',
    expected: [
      { kind: 'name', probeX: 0.30, probeY: 0.21 },
      { kind: 'birth_date', probeX: 0.24, probeY: 0.29 },
      { kind: 'phone', probeX: 0.24, probeY: 0.37 },
      { kind: 'email', probeX: 0.26, probeY: 0.45 },
      { kind: 'id_number', probeX: 0.26, probeY: 0.53 },
      { kind: 'address', probeX: 0.30, probeY: 0.61 },
    ],
    preserveProbes: [
      { label: 'clinical-hgb', x: 0.16, y: 0.77 },
      { label: 'report-date', x: 0.16, y: 0.85 },
    ],
  },
  {
    id: 'ocr-phone-tilted-shadow',
    expected: [
      { kind: 'name', probeX: 0.33, probeY: 0.24 },
      { kind: 'phone', probeX: 0.28, probeY: 0.36 },
      { kind: 'id_number', probeX: 0.28, probeY: 0.48 },
      { kind: 'birth_date', probeX: 0.28, probeY: 0.60 },
    ],
    preserveProbes: [{ label: 'clinical-wbc', x: 0.20, y: 0.78 }],
  },
  {
    id: 'ocr-rx-prescription',
    expected: [
      { kind: 'name', probeX: 0.30, probeY: 0.30 },
      { kind: 'address', probeX: 0.32, probeY: 0.38 },
      { kind: 'birth_date', probeX: 0.25, probeY: 0.46 },
      { kind: 'phone', probeX: 0.28, probeY: 0.54 },
      { kind: 'id_number', probeX: 0.24, probeY: 0.62 },
    ],
    preserveProbes: [
      { label: 'doctor-header', x: 0.25, y: 0.14 },
      { label: 'rx-drug', x: 0.22, y: 0.78 },
    ],
  },
  {
    id: 'ocr-taglish-ekonsulta',
    expected: [
      { kind: 'name', probeX: 0.28, probeY: 0.22 },
      { kind: 'birth_date', probeX: 0.40, probeY: 0.30 },
      { kind: 'address', probeX: 0.30, probeY: 0.39 },
      { kind: 'phone', probeX: 0.28, probeY: 0.55 },
      { kind: 'id_number', probeX: 0.30, probeY: 0.63 },
    ],
    preserveProbes: [{ label: 'clinical-note', x: 0.25, y: 0.80 }],
  },
  {
    id: 'ocr-stacked-labels',
    expected: [
      { kind: 'name', probeX: 0.20, probeY: 0.25 },
      { kind: 'birth_date', probeX: 0.16, probeY: 0.42 },
      { kind: 'id_number', probeX: 0.18, probeY: 0.59 },
    ],
    preserveProbes: [{ label: 'clinical-temp', x: 0.20, y: 0.78 }],
  },
  {
    id: 'ocr-faint-thermal',
    expected: [
      { kind: 'name', probeX: 0.26, probeY: 0.28 },
      { kind: 'phone', probeX: 0.26, probeY: 0.40 },
      { kind: 'id_number', probeX: 0.28, probeY: 0.52 },
    ],
    preserveProbes: [{ label: 'clinical-fbs', x: 0.20, y: 0.72 }],
  },
  {
    id: 'ocr-dense-er-header',
    expected: [
      { kind: 'name', probeX: 0.29, probeY: 0.22 },
      { kind: 'id_number', probeX: 0.27, probeY: 0.32 },
      { kind: 'id_number', probeX: 0.24, probeY: 0.42 },
      { kind: 'email', probeX: 0.26, probeY: 0.52 },
      { kind: 'phone', probeX: 0.25, probeY: 0.62 },
    ],
    preserveProbes: [{ label: 'age-sex-right', x: 0.74, y: 0.22 }],
  },
  {
    id: 'ocr-clinical-only-negative',
    expected: [],
    preserveProbes: [
      { label: 'hgb', x: 0.18, y: 0.25 },
      { label: 'bp', x: 0.18, y: 0.35 },
      { label: 'report-date', x: 0.18, y: 0.75 },
    ],
    expectZero: true,
  },
  {
    id: 'ocr-harsh-shadow-noisy',
    expected: [
      { kind: 'name', probeX: 0.32, probeY: 0.28 },
      { kind: 'phone', probeX: 0.28, probeY: 0.42 },
      { kind: 'id_number', probeX: 0.30, probeY: 0.56 },
    ],
    preserveProbes: [{ label: 'clinical-hba1c', x: 0.20, y: 0.76 }],
  },
  {
    id: 'ocr-lowres-720',
    expected: [
      { kind: 'name', probeX: 0.34, probeY: 0.236 },
      { kind: 'phone', probeX: 0.26, probeY: 0.376 },
      { kind: 'id_number', probeX: 0.22, probeY: 0.517 },
      { kind: 'birth_date', probeX: 0.28, probeY: 0.658 },
    ],
    preserveProbes: [{ label: 'clinical-alt', x: 0.20, y: 0.82 }],
  },
  {
    id: 'ocr-false-positive-trap-cbc',
    expected: [],
    preserveProbes: [
      { label: 'cbc-range', x: 0.28, y: 0.30 },
      { label: 'bp-reading', x: 0.20, y: 0.42 },
      { label: 'order-date', x: 0.24, y: 0.54 },
      { label: 'verified-doctor', x: 0.30, y: 0.68 },
      { label: 'lab-name', x: 0.28, y: 0.17 },
    ],
    expectZero: true,
  },
  {
    id: 'ocr-two-column-lab-form',
    expected: [
      { kind: 'name', probeX: 0.28, probeY: 0.237 },
      { kind: 'birth_date', probeX: 0.24, probeY: 0.347 },
      { kind: 'phone', probeX: 0.25, probeY: 0.457 },
      { kind: 'id_number', probeX: 0.28, probeY: 0.567 },
    ],
    preserveProbes: [
      { label: 'age-sex', x: 0.72, y: 0.237 },
      { label: 'date-collected', x: 0.76, y: 0.347 },
      { label: 'ward', x: 0.72, y: 0.457 },
      { label: 'room', x: 0.72, y: 0.567 },
    ],
  },
  {
    id: 'ocr-slanted-rx-filipino',
    expected: [
      { kind: 'name', probeX: 0.22, probeY: 0.244 },
      { kind: 'birth_date', probeX: 0.26, probeY: 0.364 },
      { kind: 'address', probeX: 0.28, probeY: 0.484 },
      { kind: 'phone', probeX: 0.26, probeY: 0.604 },
    ],
    preserveProbes: [{ label: 'rx-paracetamol', x: 0.25, y: 0.80 }],
  },
];

interface FaceCase {
  id: string;
  mode: PhotoMode;
  expectFaces: number;
  /** Also verify OCR text PII detected on document-with-id-photo case. */
  expectOcrMin?: number;
}

const FACE_CASES: readonly FaceCase[] = [
  { id: 'face-portrait-upright', mode: 'body', expectFaces: 1 },
  { id: 'face-portrait-tilted-25deg', mode: 'body', expectFaces: 1 },
  { id: 'face-group-3-varying-depth', mode: 'body', expectFaces: 3 },
  { id: 'face-group-4-across-seams', mode: 'body', expectFaces: 4 },
  { id: 'face-tall-9x16-two-small', mode: 'body', expectFaces: 2 },
  { id: 'face-portrait-dim-indoor', mode: 'body', expectFaces: 1 },
  { id: 'face-midground-hand-near-chin', mode: 'body', expectFaces: 1 },
  { id: 'face-document-with-id-photo', mode: 'document', expectFaces: 1, expectOcrMin: 3 },
  { id: 'face-nonface-skin-negative', mode: 'body', expectFaces: 0 },
  { id: 'face-nonface-dense-doc-negative', mode: 'document', expectFaces: 0 },
];

async function waitForServer(url: string, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server not ready at ${url}`);
}

function clarityMatches(
  expected: ClarityCase['expect'],
  passed: boolean,
  issues: readonly ClarityIssueKind[],
): boolean {
  if (expected === 'clear') return passed;
  if (expected === 'blurry_or_bright') {
    return !passed && (issues.includes('blurry') || issues.includes('too_bright'));
  }
  if (expected === 'dark_or_blurry') {
    return !passed && (issues.includes('too_dark') || issues.includes('blurry'));
  }
  return !passed && issues.includes(expected);
}

async function renderClarityFixture(
  page: Page,
  caseId: string,
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const res = await page.evaluate((id) => {
    const w = 640;
    const h = 480;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    let seed = 9001 + id.length * 37;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    const addNoise = (amp: number) => {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = Math.round(rand() * amp);
        d[i] = Math.max(0, Math.min(255, (d[i] ?? 0) + n));
        d[i + 1] = Math.max(0, Math.min(255, (d[i + 1] ?? 0) + n));
        d[i + 2] = Math.max(0, Math.min(255, (d[i + 2] ?? 0) + n));
      }
      ctx.putImageData(img, 0, 0);
    };

    const drawDocLines = (
      target: CanvasRenderingContext2D,
      textColor = '#141414',
      bg = '#F6F6F2',
      sparse = false,
    ) => {
      target.fillStyle = bg;
      target.fillRect(0, 0, w, h);
      target.fillStyle = 'rgb(15, 92, 92)';
      target.fillRect(0, 0, w, 58);
      target.fillStyle = textColor;
      if (sparse) {
        target.font = 'bold 24px sans-serif';
        target.fillText('CLINIC PRESCRIPTION', 175, 160);
        target.font = '19px sans-serif';
        target.fillText('Rx: Amoxicillin 500mg', 180, 220);
        target.fillText('Take 1 cap every 8 hrs', 180, 258);
        target.fillText('for 7 days (#21)', 180, 296);
        return;
      }
      target.font = 'bold 26px sans-serif';
      target.fillText('SYNTHETIC LAB REPORT', 90, 118);
      target.font = '20px sans-serif';
      target.fillText('Patient: JUAN DELA CRUZ   Age: 34', 90, 170);
      target.fillText('Mobile: 0917-555-0199', 90, 206);
      target.fillText('Hemoglobin: 13.8 g/dL   WBC: 6.4', 90, 260);
      target.fillText('Platelets: 240 K/uL     FBS: 92', 90, 298);
      target.fillText('Creatinine: 0.9 mg/dL   ALT: 24', 90, 336);
      target.fillText('Date: 2026-12-20        Ref: OK', 90, 374);
    };

    const drawSkinLesion = (
      target: CanvasRenderingContext2D,
      base: [number, number, number],
      lesion: [number, number, number],
      darkBg = false,
      lowContrast = false,
      radiusScale = 1.0,
    ) => {
      if (darkBg) {
        target.fillStyle = 'rgb(20, 22, 26)';
        target.fillRect(0, 0, w, h);
        target.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
        target.fillRect(110, 40, 420, 400);
      } else {
        target.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
        target.fillRect(0, 0, w, h);
      }

      // Natural skin lighting falloff + subtle creases
      const cx = w * 0.5;
      const cy = h * 0.5;
      const rOuter = 135 * radiusScale;
      const grad = target.createRadialGradient(cx - 20, cy - 20, 10, cx, cy, 260);
      grad.addColorStop(0, 'rgba(255,255,255,0.08)');
      grad.addColorStop(1, 'rgba(0,0,0,0.14)');
      target.fillStyle = grad;
      target.fillRect(darkBg ? 110 : 0, darkBg ? 40 : 0, darkBg ? 420 : w, darkBg ? 400 : h);

      // Fine skin crease lines
      target.strokeStyle = lowContrast
        ? `rgba(${Math.max(0, base[0] - 28)}, ${Math.max(0, base[1] - 24)}, ${Math.max(0, base[2] - 20)}, 0.55)`
        : `rgba(${Math.max(0, base[0] - 42)}, ${Math.max(0, base[1] - 32)}, ${Math.max(0, base[2] - 26)}, 0.55)`;
      target.lineWidth = 1.5;
      for (let i = 0; i < 16; i += 1) {
        const yy = 120 + i * 16;
        target.beginPath();
        target.moveTo(cx - rOuter * 0.9, yy);
        target.quadraticCurveTo(cx, yy + ((i % 2 === 0 ? 1 : -1) * 5), cx + rOuter * 0.9, yy + 2);
        target.stroke();
      }

      // Distinct textured rash / lesion cluster in center
      target.fillStyle = `rgb(${lesion[0]}, ${lesion[1]}, ${lesion[2]})`;
      target.beginPath();
      target.ellipse(cx, cy, rOuter * 0.62, rOuter * 0.48, 0.25, 0, Math.PI * 2);
      target.fill();

      // Inner lesion texture / bumps / crust
      for (let i = 0; i < 55; i += 1) {
        const ang = (i * 2.39996) % (Math.PI * 2);
        const dist = Math.sqrt(i / 55) * rOuter * 0.52;
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist * 0.78;
        const dark = i % 2 === 0;
        target.fillStyle = dark
          ? `rgba(${Math.max(0, lesion[0] - 48)}, ${Math.max(0, lesion[1] - 38)}, ${Math.max(0, lesion[2] - 32)}, 0.85)`
          : `rgba(${Math.min(255, base[0] + 28)}, ${Math.min(255, base[1] + 22)}, ${Math.min(255, base[2] + 18)}, 0.78)`;
        target.beginPath();
        target.arc(px, py, 2.5 + (i % 4), 0, Math.PI * 2);
        target.fill();
      }
    };

    const drawMotionSmear = (
      drawBase: (t: CanvasRenderingContext2D) => void,
      dxTotal: number,
      dyTotal: number,
      steps = 17,
    ) => {
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d')!;
      drawBase(octx);
      ctx.fillStyle = '#F6F6F2';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < steps; i += 1) {
        const f = i / (steps - 1) - 0.5;
        ctx.globalAlpha = 1 / steps;
        ctx.drawImage(off, f * dxTotal, f * dyTotal);
      }
      ctx.globalAlpha = 1;
    };

    // Document fixtures
    if (id === 'doc-sharp-daylight') {
      drawDocLines(ctx);
    } else if (id === 'doc-sharp-indoor-shadow') {
      ctx.fillStyle = '#EBE2CF';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((2.5 * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
      drawDocLines(ctx, '#22201C', '#F2E9D5');
      ctx.restore();
      const shade = ctx.createLinearGradient(0, 0, w, h);
      shade.addColorStop(0, 'rgba(20,16,8,0.34)');
      shade.addColorStop(0.55, 'rgba(20,16,8,0.08)');
      shade.addColorStop(1, 'rgba(255,244,214,0.08)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      addNoise(8);
    } else if (id === 'doc-sharp-faint-receipt') {
      drawDocLines(ctx, '#7E7E78', '#ECECE6');
      addNoise(5);
    } else if (id === 'doc-sharp-sparse-rx') {
      drawDocLines(ctx, '#1C1C1C', '#F9F9F7', true);
    } else if (id === 'doc-sharp-ultra-sparse-white') {
      // Zero-FP guard: pure #FFFFFF paper with just 3 crisp black text lines
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('Rx: Paracetamol 500mg', 140, 180);
      ctx.font = '22px sans-serif';
      ctx.fillText('Take 1 tablet every 6 hrs', 140, 240);
      ctx.fillText('as needed for fever (#10)', 140, 290);
    } else if (id === 'doc-sharp-dark-table') {
      ctx.fillStyle = '#2A211A';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w * 0.12, h * 0.08);
      ctx.scale(0.76, 0.84);
      drawDocLines(ctx);
      ctx.restore();
    } else if (id === 'doc-blur-mild-2.5px') {
      ctx.filter = 'blur(2.5px)';
      drawDocLines(ctx);
      ctx.filter = 'none';
      addNoise(10);
    } else if (id === 'doc-blur-heavy-4px-noisy') {
      ctx.filter = 'blur(4px)';
      drawDocLines(ctx);
      ctx.filter = 'none';
      addNoise(15);
    } else if (id === 'doc-motion-horizontal') {
      drawMotionSmear((t) => drawDocLines(t), 18, 0, 19);
    } else if (id === 'doc-motion-diagonal') {
      drawMotionSmear((t) => drawDocLines(t), 14, 14, 19);
    } else if (id === 'doc-too-dark') {
      drawDocLines(ctx, '#101010', '#484644');
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(0, 0, w, h);
      addNoise(6);
    } else if (id === 'doc-too-bright-glare') {
      drawDocLines(ctx, '#DEDEDE', '#FCFCFC');
      const glare = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.45, 340);
      glare.addColorStop(0, 'rgba(255,255,255,0.96)');
      glare.addColorStop(1, 'rgba(255,255,255,0.72)');
      ctx.fillStyle = glare;
      ctx.fillRect(0, 0, w, h);
    } else if (id === 'doc-blank-wall') {
      ctx.fillStyle = '#DEDCD8';
      ctx.fillRect(0, 0, w, h);
      addNoise(4);
    } else if (id === 'doc-sharp-angled-4deg') {
      ctx.fillStyle = '#DDD5C7';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((4 * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
      drawDocLines(ctx, '#1A1A1A', '#F6F4EE');
      ctx.restore();
      addNoise(6);
    } else if (id === 'doc-blur-mild-2px-smallfont') {
      ctx.filter = 'blur(2.0px)';
      ctx.fillStyle = '#F6F6F2';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgb(15, 92, 92)';
      ctx.fillRect(0, 0, w, 52);
      ctx.fillStyle = '#181818';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('CLINIC LABORATORY SUMMARY', 70, 108);
      ctx.font = '14px sans-serif';
      const lines = [
        'Hemoglobin: 13.8 g/dL   Ref: 12.0-16.0   Flag: N',
        'Hematocrit: 41.2 %      Ref: 36.0-48.0   Flag: N',
        'WBC Count:  6.4 K/uL    Ref: 4.5-11.0    Flag: N',
        'Platelets:  240 K/uL    Ref: 150-400     Flag: N',
        'Creatinine: 0.88 mg/dL  Ref: 0.60-1.20   Flag: N',
        'ALT (SGPT): 24 U/L      Ref: 7-56        Flag: N',
        'AST (SGOT): 21 U/L      Ref: 10-40       Flag: N',
        'FBS:        92 mg/dL    Ref: 70-99       Flag: N',
        'Total Chol: 178 mg/dL   Ref: <200        Flag: N',
        'Triglyc:    112 mg/dL   Ref: <150        Flag: N',
      ];
      lines.forEach((ln, idx) => ctx.fillText(ln, 70, 148 + idx * 28));
      ctx.filter = 'none';
      addNoise(6);
    }
    // Body fixtures
    else if (id === 'body-fair-sharp') {
      drawSkinLesion(ctx, [220, 180, 152], [186, 90, 82]);
      addNoise(8);
    } else if (id === 'body-moreno-sharp') {
      drawSkinLesion(ctx, [168, 118, 86], [148, 72, 56]);
      addNoise(8);
    } else if (id === 'body-deepbrown-sharp') {
      drawSkinLesion(ctx, [98, 64, 46], [122, 52, 42]);
      addNoise(8);
    } else if (id === 'body-bokeh-macro') {
      const bg = document.createElement('canvas');
      bg.width = w;
      bg.height = h;
      const bctx = bg.getContext('2d')!;
      bctx.fillStyle = '#6C7A6F';
      bctx.fillRect(0, 0, w, h);
      bctx.fillStyle = '#4E584F';
      bctx.fillRect(0, 0, 220, h);
      ctx.filter = 'blur(12px)';
      ctx.drawImage(bg, 0, 0);
      ctx.filter = 'none';
      // Crisp central macro subject covering middle ~38%
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, 130, 115, 0, 0, Math.PI * 2);
      ctx.clip();
      drawSkinLesion(ctx, [168, 118, 86], [156, 68, 56], false, false, 0.72);
      ctx.restore();
      addNoise(6);
    } else if (id === 'body-dark-room-bg') {
      drawSkinLesion(ctx, [158, 110, 78], [142, 66, 52], true);
      addNoise(7);
    } else if (id === 'body-blur-3.5px-noisy') {
      ctx.filter = 'blur(3.5px)';
      drawSkinLesion(ctx, [168, 118, 86], [148, 72, 56]);
      ctx.filter = 'none';
      addNoise(14);
    } else if (id === 'body-motion-shake') {
      drawMotionSmear((t) => drawSkinLesion(t, [168, 118, 86], [148, 72, 56]), 16, 16, 19);
    } else if (id === 'body-too-dark') {
      drawSkinLesion(ctx, [32, 22, 18], [40, 18, 15]);
      addNoise(6);
    } else if (id === 'body-too-bright-flash') {
      drawSkinLesion(ctx, [242, 232, 224], [248, 220, 214]);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(0, 0, w, h);
    } else if (id === 'body-finger-over-lens') {
      ctx.filter = 'blur(10px)';
      ctx.fillStyle = 'rgb(75, 22, 18)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgb(42, 12, 10)';
      ctx.beginPath();
      ctx.arc(w * 0.6, h * 0.5, 240, 0, Math.PI * 2);
      ctx.fill();
      ctx.filter = 'none';
      addNoise(5);
    } else if (id === 'body-soft-low-contrast-sharp') {
      drawSkinLesion(ctx, [202, 166, 142], [186, 134, 118], false, true);
      addNoise(6);
    } else if (id === 'body-blur-heavy-6px') {
      ctx.filter = 'blur(6px)';
      drawSkinLesion(ctx, [168, 118, 86], [148, 72, 56]);
      ctx.filter = 'none';
      addNoise(8);
    } else if (id === 'body-sharp-eye-closeup') {
      ctx.fillStyle = 'rgb(168, 118, 86)';
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 280);
      grad.addColorStop(0, 'rgba(255,255,255,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Crisp synthetic sclera, iris, pupil, eyelids, lashes
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(120, 245);
      ctx.quadraticCurveTo(320, 120, 520, 245);
      ctx.quadraticCurveTo(320, 360, 120, 245);
      ctx.closePath();
      ctx.fillStyle = '#F2ECE8';
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = '#5B3A24';
      ctx.beginPath();
      ctx.arc(320, 242, 74, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#14100E';
      ctx.beginPath();
      ctx.arc(320, 242, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(342, 218, 12, 0, Math.PI * 2);
      ctx.fill();
      // Fine red vessels on sclera
      ctx.strokeStyle = 'rgba(180, 42, 42, 0.72)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i += 1) {
        ctx.beginPath();
        ctx.moveTo(135 + i * 6, 248 + (i % 3) * 10 - 10);
        ctx.quadraticCurveTo(195, 232 + i * 5, 248, 246 + (i % 2) * 8);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = '#241812';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(118, 245);
      ctx.quadraticCurveTo(320, 118, 522, 245);
      ctx.stroke();
      for (let i = 0; i < 18; i += 1) {
        const t = i / 17;
        const lx = 135 + t * 370;
        const ly = 242 - Math.sin(t * Math.PI) * 62;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + (t - 0.5) * 28, ly - 24);
        ctx.stroke();
      }
      addNoise(6);
    } else if (id === 'body-sharp-indoor-dim') {
      // Dim indoor brown skin (meanLuma ~ 68), sharp textured lesion
      drawSkinLesion(ctx, [86, 62, 48], [108, 48, 38]);
      addNoise(6);
    }

    // Re-encode through JPEG q=0.80 so compression artifacts mirror real phones
    const jpegUrl = c.toDataURL('image/jpeg', 0.80);
    return new Promise<{ width: number; height: number; b64: string }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, w, h).data;
        const u = new Uint8Array(data.buffer);
        let bin = '';
        for (let i = 0; i < u.length; i += 0x8000) {
          bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
        }
        resolve({ width: w, height: h, b64: btoa(bin) });
      };
      img.src = jpegUrl;
    });
  }, caseId);

  return {
    width: res.width,
    height: res.height,
    rgba: new Uint8ClampedArray(Buffer.from(res.b64, 'base64')),
  };
}

async function renderOcrFixture(
  page: Page,
  caseId: string,
): Promise<{ bytes: Uint8Array; mime: string; name: string }> {
  const res = await page.evaluate((id) => {
    const w = 1200;
    const h = 900;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    let mime = 'image/png';
    let q = 0.92;

    if (id === 'ocr-standard-lab') {
      ctx.fillStyle = 'rgb(15,92,92)';
      ctx.fillRect(0, 0, w, 95);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText('SYNTHETIC LABORATORY RESULT', 60, 62);
      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient Name: JUAN DELA CRUZ', 60, 195);
      ctx.fillText('Birth Date: 04/12/1990', 60, 267);
      ctx.fillText('Mobile: 0917-555-0199', 60, 339);
      ctx.fillText('Email: juan.cruz@example.ph', 60, 411);
      ctx.fillText('PhilHealth: 12-345678901-2', 60, 483);
      ctx.fillText('Address: 45 Mabini St, Quezon City', 60, 555);
      ctx.fillText('Hemoglobin: 13.8 g/dL', 60, 700);
      ctx.fillText('Report Date: 2026-12-20', 60, 772);
    } else if (id === 'ocr-phone-tilted-shadow') {
      mime = 'image/jpeg';
      q = 0.78;
      ctx.fillStyle = '#EFE8D8';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((1.8 * Math.PI) / 180);
      ctx.translate(-w / 2, -h / 2);
      ctx.fillStyle = '#F7F1E3';
      ctx.fillRect(40, 40, w - 80, h - 80);
      ctx.fillStyle = '#221F1A';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CLINIC LAB SUMMARY', 80, 130);
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient Name: MIGUEL TAN', 80, 222);
      ctx.fillText('Mobile: 0918 444 2211', 80, 330);
      ctx.fillText('PhilHealth: 14-123456789-0', 80, 438);
      ctx.fillText('Date of Birth: 08/19/1987', 80, 546);
      ctx.fillText('WBC: 7.2   Platelets: 255 K/uL', 80, 710);
      ctx.restore();
      const shade = ctx.createLinearGradient(0, 0, w, h);
      shade.addColorStop(0, 'rgba(30,22,10,0.34)');
      shade.addColorStop(0.5, 'rgba(30,22,10,0.12)');
      shade.addColorStop(1, 'rgba(255,248,220,0.02)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      let s = 777;
      for (let i = 0; i < img.data.length; i += 4) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const n = Math.round(((s / 0xffffffff) * 2 - 1) * 8);
        img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
        img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
        img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
      }
      ctx.putImageData(img, 0, 0);
    } else if (id === 'ocr-rx-prescription') {
      ctx.fillStyle = '#0F5C5C';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('St. Luke Synthetic Clinic', 60, 80);
      ctx.fillStyle = '#1E293B';
      ctx.font = '28px sans-serif';
      ctx.fillText('Dr. Elena Cruz, MD   PRC Demo', 60, 130);
      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Name: CLARA VILLANUEVA', 60, 275);
      ctx.fillText('Address: 18 Taft Ave, Manila', 60, 347);
      ctx.fillText('Bday: 11/03/1995', 60, 419);
      ctx.fillText('Mobile: +63 917 555 0199', 60, 491);
      ctx.fillText('TIN: 123-456-789-000', 60, 563);
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText('Rx  Amoxicillin 500mg #21', 60, 710);
    } else if (id === 'ocr-taglish-ekonsulta') {
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, w, 90);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('BUOD NG KONSULTASYON', 60, 58);
      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Pangalan: PEDRO REYES', 60, 205);
      ctx.fillText('Petsa ng Kapanganakan: Mayo 12, 1988', 60, 277);
      ctx.fillText('Tirahan: 123 Katipunan Ave.', 60, 349);
      ctx.fillText('Brgy. Loyola Heights, Quezon City 1108', 60, 397);
      ctx.fillText('Cellphone: 0998 765 4321', 60, 502);
      ctx.fillText('PhilSys: 1234-5678-9012-3456', 60, 574);
      ctx.fillText('Paalala: Uminom ng tubig araw-araw.', 60, 725);
    } else if (id === 'ocr-stacked-labels') {
      ctx.fillStyle = '#000000';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('PATIENT NAME', 60, 175);
      ctx.font = '34px sans-serif';
      ctx.fillText('SANTOS, JOSE R.', 60, 232);

      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('DATE OF BIRTH', 60, 328);
      ctx.font = '34px sans-serif';
      ctx.fillText('1992-07-19', 60, 385);

      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('SSS NO.', 60, 480);
      ctx.font = '34px sans-serif';
      ctx.fillText('34-5678901-2', 60, 537);

      ctx.font = '30px sans-serif';
      ctx.fillText('Temperature: 36.8 C', 60, 710);
    } else if (id === 'ocr-faint-thermal') {
      mime = 'image/jpeg';
      q = 0.80;
      ctx.fillStyle = '#ECECE6';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#7E7E7A';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CLINIC RECEIPT COPY', 60, 130);
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient: REYES, ANNA', 60, 258);
      ctx.fillText('Mobile: 0917 888 1234', 60, 366);
      ctx.fillText('PhilHealth: 12-987654321-0', 60, 474);
      ctx.fillText('FBS: 95 mg/dL', 60, 654);
    } else if (id === 'ocr-dense-er-header') {
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, w, 90);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText('EMERGENCY RECORD SUMMARY', 60, 56);
      ctx.fillStyle = '#000000';
      ctx.font = '30px sans-serif';
      ctx.fillText('Patient Name: ROSA MENDOZA', 60, 204);
      ctx.fillText('Age: 42   Sex: F', 800, 204);
      ctx.fillText('Hospital No: H-2026-88412', 60, 294);
      ctx.fillText('UMID: 0111-2345678-9', 60, 384);
      ctx.fillText('Email: rosa.mendoza@mail.ph', 60, 474);
      ctx.fillText('Landline: (02) 8555-1234', 60, 564);
      ctx.fillText('Diagnosis: Pending physician review', 60, 725);
    } else if (id === 'ocr-clinical-only-negative') {
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, w, 90);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CLINICAL VALUES ONLY', 60, 58);
      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Hemoglobin: 13.8 g/dL', 60, 232);
      ctx.fillText('BP: 130/85 mmHg', 60, 320);
      ctx.fillText('HR: 78 bpm', 60, 408);
      ctx.fillText('Temp: 37.2 C', 60, 496);
      ctx.fillText('Glucose: 108 mg/dL', 60, 584);
      ctx.fillText('Report Date: 2026-12-20', 60, 680);
      ctx.fillText('Date Printed: 2026-12-21', 60, 768);
    } else if (id === 'ocr-harsh-shadow-noisy') {
      mime = 'image/jpeg';
      q = 0.72;
      ctx.fillStyle = '#E8E0CE';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#4A463E';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CLINIC SLIP', 80, 140);
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient Name: CARLOS LIM', 80, 260);
      ctx.fillText('Mobile: 0920-555-7788', 80, 386);
      ctx.fillText('PhilHealth: 15-112233445-6', 80, 512);
      ctx.fillText('HbA1c: 5.8 %', 80, 690);
      const shade = ctx.createLinearGradient(0, 0, w, h);
      shade.addColorStop(0, 'rgba(15,10,5,0.52)');
      shade.addColorStop(0.55, 'rgba(15,10,5,0.22)');
      shade.addColorStop(1, 'rgba(255,248,220,0.02)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      let s = 12345;
      for (let i = 0; i < img.data.length; i += 4) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const n = Math.round(((s / 0xffffffff) * 2 - 1) * 12);
        img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
        img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
        img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
      }
      ctx.putImageData(img, 0, 0);
    } else if (id === 'ocr-lowres-720') {
      mime = 'image/jpeg';
      q = 0.80;
      c.width = 720;
      c.height = 540;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 720, 540);
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, 720, 56);
      ctx.fillStyle = '#111111';
      ctx.font = '19px sans-serif';
      ctx.fillText('Patient Name: ELENA BAUTISTA', 40, 134);
      ctx.fillText('Mobile: 0916-333-9900', 40, 210);
      ctx.fillText('SSS: 33-9876543-1', 40, 286);
      ctx.fillText('Birth Date: 02/14/1991', 40, 362);
      ctx.fillText('ALT: 22 U/L', 40, 446);
    } else if (id === 'ocr-false-positive-trap-cbc') {
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, w, 90);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CBC / CHEMISTRY / LIPID PANEL', 60, 58);
      ctx.fillStyle = '#000000';
      ctx.font = '28px sans-serif';
      ctx.fillText('Metro Health Diagnostics', 60, 152);
      ctx.fillText('Creatinine: 0.92 mg/dL   Range: 0.60-1.20', 60, 268);
      ctx.fillText('BP: 120/80 mmHg          HR: 74 bpm', 60, 376);
      ctx.fillText('Order Date: 2026-12-20   Lipid LDL: 112', 60, 484);
      ctx.fillText('Verified by: Dr. Marco Santos, RMT', 60, 610);
      ctx.fillText('HDL: 52 mg/dL   Triglycerides: 124 mg/dL', 60, 700);
      ctx.fillText('CBC WBC: 6.8   Hgb: 14.1   Plt: 265', 60, 780);
    } else if (id === 'ocr-two-column-lab-form') {
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, w, 90);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText('OUTPATIENT LAB FORM', 60, 56);
      ctx.fillStyle = '#000000';
      ctx.font = '28px sans-serif';
      ctx.fillText('Patient Name: DELA CRUZ, ANA', 60, 224);
      ctx.fillText('Age/Sex: 28/F', 760, 224);
      ctx.fillText('Birth Date: 09/15/1998', 60, 323);
      ctx.fillText('Date Collected: 12/23/2026', 760, 323);
      ctx.fillText('Mobile: 0917-222-3344', 60, 422);
      ctx.fillText('Ward: OPD', 760, 422);
      ctx.fillText('PhilHealth: 19-001122334-5', 60, 521);
      ctx.fillText('Room: 204', 760, 521);
      ctx.fillText('Urinalysis: Normal   Glucose: 94 mg/dL', 60, 690);
    } else if (id === 'ocr-slanted-rx-filipino') {
      mime = 'image/jpeg';
      q = 0.84;
      ctx.fillStyle = '#F7F5EE';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0F5C5C';
      ctx.font = 'bold italic 34px sans-serif';
      ctx.fillText('Reseta — Klinika Demo', 60, 88);
      ctx.fillStyle = '#141414';
      ctx.font = 'italic 32px sans-serif';
      ctx.fillText('Name: LIZA TEST', 60, 232);
      ctx.fillText('Bday: Pebrero 8, 1994', 60, 340);
      ctx.fillText('Address: 77 Ayala Ave, Makati', 60, 448);
      ctx.fillText('Contact: +639178889900', 60, 556);
      ctx.font = 'bold italic 34px sans-serif';
      ctx.fillText('Rx: Paracetamol 500mg #10', 60, 718);
    }

    const url = c.toDataURL(mime, q);
    return { b64: url.split(',')[1] ?? '', mime };
  }, caseId);

  return {
    bytes: new Uint8Array(Buffer.from(res.b64, 'base64')),
    mime: res.mime,
    name: `${caseId}.${res.mime === 'image/png' ? 'png' : 'jpg'}`,
  };
}

async function decodePngOrJpeg(
  page: Page,
  bytes: Uint8Array,
): Promise<{ width: number; height: number; data: Uint8Array }> {
  const b64 = Buffer.from(bytes).toString('base64');
  const res = await page.evaluate(async (input) => {
    const bin = atob(input);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([arr], { type: 'image/jpeg' }), {
      imageOrientation: 'none',
    });
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const u = new Uint8Array(img.data.buffer);
    let out = '';
    for (let i = 0; i < u.length; i += 0x8000) {
      out += String.fromCharCode(...u.subarray(i, i + 0x8000));
    }
    return { width: c.width, height: c.height, b64: btoa(out) };
  }, b64);
  return {
    width: res.width,
    height: res.height,
    data: new Uint8Array(Buffer.from(res.b64, 'base64')),
  };
}

/**
 * Returns true only if a solid black redaction box covers the probe point
 * (all pixels inside a 13x13 patch are RGB < 12). Avoids false hits on thin
 * uncovered #000000 text strokes on white paper.
 */
function isBlackAt(
  img: { width: number; height: number; data: Uint8Array },
  nx: number,
  ny: number,
): boolean {
  const cx = Math.max(4, Math.min(img.width - 5, Math.round(nx * img.width)));
  const cy = Math.max(4, Math.min(img.height - 5, Math.round(ny * img.height)));
  for (let dy = -4; dy <= 4; dy += 2) {
    for (let dx = -4; dx <= 4; dx += 2) {
      const idx = ((cy + dy) * img.width + (cx + dx)) * 4;
      if (
        (img.data[idx] ?? 255) >= 12 ||
        (img.data[idx + 1] ?? 255) >= 12 ||
        (img.data[idx + 2] ?? 255) >= 12
      ) {
        return false;
      }
    }
  }
  return true;
}

const KIND_TO_LABEL: Record<PiiKind, string> = {
  phone: 'Phone number',
  email: 'Email address',
  id_number: 'ID number',
  name: 'Name',
  address: 'Address',
  birth_date: 'Birth date',
};

async function renderFaceFixture(
  page: Page,
  caseId: string,
  portraitBytes: Uint8Array,
): Promise<{ bytes: Uint8Array; mime: string; name: string }> {
  if (caseId === 'face-portrait-upright') {
    return { bytes: portraitBytes, mime: 'image/jpeg', name: `${caseId}.jpg` };
  }
  const b64 = Buffer.from(portraitBytes).toString('base64');
  const res = await page.evaluate(
    async ({ id, inputB64 }) => {
      if (id === 'face-nonface-skin-negative') {
        const w = 640;
        const h = 480;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = 'rgb(168, 118, 86)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgb(148, 68, 52)';
        ctx.beginPath();
        ctx.ellipse(320, 240, 90, 68, 0.3, 0, Math.PI * 2);
        ctx.fill();
        for (let i = 0; i < 40; i += 1) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(110,44,34,0.8)' : 'rgba(195,148,116,0.7)';
          ctx.beginPath();
          ctx.arc(260 + (i % 8) * 18, 200 + Math.floor(i / 8) * 18, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        const url = c.toDataURL('image/jpeg', 0.85);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-nonface-dense-doc-negative') {
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = 900;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#0F5C5C';
        ctx.fillRect(0, 0, c.width, 90);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText('CBC / CHEMISTRY SUMMARY', 60, 58);
        ctx.fillStyle = '#000000';
        ctx.font = '28px sans-serif';
        for (let i = 0; i < 12; i += 1) {
          ctx.fillText(`Metric ${i + 1}: 13.8 g/dL   Ref: 12.0-16.0`, 60, 150 + i * 55);
        }
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      const bin = atob(inputB64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([arr], { type: 'image/jpeg' }));

      if (id === 'face-portrait-tilted-25deg') {
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#D8D4CC';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate((25 * Math.PI) / 180);
        ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-group-3-varying-depth') {
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 960;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#E8E4DC';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bmp, 80, 320, 340, 340);
        ctx.drawImage(bmp, 490, 300, 195, 195);
        ctx.save();
        ctx.translate(770, 370);
        ctx.rotate((-18 * Math.PI) / 180);
        ctx.drawImage(bmp, -72, -72, 145, 145);
        ctx.restore();
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-group-4-across-seams') {
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 960;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#DCE2E8';
        ctx.fillRect(0, 0, c.width, c.height);
        for (const [x, y] of [[120, 360], [420, 380], [720, 350], [980, 390]]) {
          ctx.drawImage(bmp, x!, y!, 175, 175);
        }
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-tall-9x16-two-small') {
        const c = document.createElement('canvas');
        c.width = 720;
        c.height = 1280;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#E4DFD7';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bmp, 90, 220, 180, 180);
        ctx.drawImage(bmp, 420, 660, 150, 150);
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-portrait-dim-indoor') {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 800;
        const ctx = c.getContext('2d')!;
        ctx.filter = 'brightness(0.45)';
        ctx.drawImage(bmp, 0, 0, 800, 800);
        ctx.filter = 'none';
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      if (id === 'face-midground-hand-near-chin') {
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 960;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#EAE6DF';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bmp, 480, 280, 220, 220);
        ctx.fillStyle = '#C99878';
        ctx.fillRect(605, 420, 26, 60);
        bmp.close();
        const url = c.toDataURL('image/jpeg', 0.88);
        return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
      }

      // face-document-with-id-photo: PH lab form + embedded fictional portrait in top-right corner
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = 900;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#0F5C5C';
      ctx.fillRect(0, 0, c.width, 95);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('CLINIC PATIENT RECORD WITH PHOTO', 60, 60);

      // Draw ID photo on right side
      const photoSize = 260;
      const photoX = 870;
      const photoY = 140;
      const cropSide = Math.min(bmp.width, bmp.height);
      const sx = (bmp.width - cropSide) / 2;
      const sy = Math.max(0, (bmp.height - cropSide) * 0.25);
      ctx.drawImage(bmp, sx, sy, cropSide, cropSide, photoX, photoY, photoSize, photoSize);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 3;
      ctx.strokeRect(photoX, photoY, photoSize, photoSize);
      bmp.close();

      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient Name: MATEO CRUZ', 60, 200);
      ctx.fillText('Birth Date: 03/21/1993', 60, 290);
      ctx.fillText('Mobile: 0917-444-8899', 60, 380);
      ctx.fillText('PhilHealth: 18-334455667-8', 60, 470);
      ctx.fillText('Hemoglobin: 14.0 g/dL   WBC: 6.1', 60, 680);
      ctx.fillText('Report Date: 2026-12-22', 60, 760);

      const url = c.toDataURL('image/jpeg', 0.90);
      return { b64: url.split(',')[1] ?? '', mime: 'image/jpeg' };
    },
    { id: caseId, inputB64: b64 },
  );

  return {
    bytes: new Uint8Array(Buffer.from(res.b64, 'base64')),
    mime: res.mime,
    name: `${caseId}.jpg`,
  };
}

async function main(): Promise<void> {
  const viteBin = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'vite');
  const serverProc: ChildProcess = spawn(
    viteBin,
    ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: PROJECT_ROOT, stdio: 'pipe' },
  );

  let browser: Browser | null = null;
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      executablePath: '/usr/bin/chromium',
      headless: true,
      ignoreDefaultArgs: ['--disable-gpu'],
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=gl-egl',
        '--ignore-gpu-blocklist',
      ],
    });

    const helperCtx = await browser.newContext();
    const helperPage = await helperCtx.newPage();
    await helperPage.setContent('<!doctype html><html><body></body></html>');

    console.log(`\n=== CLARITY BENCHMARK (${CLARITY_CASES.length} synthetic + 6 real-photo degraded = ${CLARITY_CASES.length + 6} images) ===`);
    let clarityPass = 0;
    for (const tc of CLARITY_CASES) {
      const fx = await renderClarityFixture(helperPage, tc.id);
      const r = analyzeClarityFromRgba(fx.rgba, fx.width, fx.height, tc.mode);
      const ok = clarityMatches(tc.expect, r.passed, r.issues);
      if (ok) clarityPass += 1;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${tc.id.padEnd(28)} ${tc.mode.padEnd(8)} expect=${tc.expect.padEnd(16)} got=${(r.passed ? 'clear' : r.issues.join('+')).padEnd(20)} sharp=${String(r.metrics.sharpnessScore).padStart(3)}/${r.metrics.minSharpnessTarget} ed=${r.metrics.edgeDensity.toFixed(3)} luma=${r.metrics.meanLuma.toFixed(0).padStart(3)} p10=${String(r.metrics.p10Luma).padStart(3)} p90=${String(r.metrics.p90Luma).padStart(3)} br=${r.metrics.brightRatio.toFixed(2)}`,
      );
    }

    const realClarityCases: ReadonlyArray<{
      id: string;
      file: string;
      mode: PhotoMode;
      fx: 'none' | 'blur3' | 'blur4' | 'dark' | 'very_dark' | 'glare';
      expect: ClarityCase['expect'];
    }> = [
      { id: 'real-doc-sharp-lab', file: 'synthetic-lab-photo.jpg', mode: 'document', fx: 'none', expect: 'clear' },
      { id: 'real-doc-blur-3px', file: 'synthetic-lab-photo.jpg', mode: 'document', fx: 'blur3', expect: 'blurry' },
      { id: 'real-doc-dark-receipt', file: 'messy-thermal-receipt.jpg', mode: 'document', fx: 'dark', expect: 'too_dark' },
      { id: 'real-doc-flash-washout', file: 'messy-laminated-id-glare.jpg', mode: 'document', fx: 'glare', expect: 'too_bright' },
      { id: 'real-body-blur-4px', file: 'synthetic-skin-forearm.jpg', mode: 'body', fx: 'blur4', expect: 'blurry' },
      { id: 'real-body-very-dark', file: 'messy-dim-group-clutter.jpg', mode: 'body', fx: 'very_dark', expect: 'too_dark' },
    ];

    for (const tc of realClarityCases) {
      const b64 = (await readFile(path.join(PROJECT_ROOT, 'tests', 'fixtures', tc.file))).toString('base64');
      const dec = await helperPage.evaluate(
        async ({ inputB64, fx }) => {
          const bin = atob(inputB64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          const bmp = await createImageBitmap(new Blob([arr], { type: 'image/jpeg' }));
          const sc = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
          const w = Math.round(bmp.width * sc);
          const h = Math.round(bmp.height * sc);
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d')!;
          if (fx === 'blur3') ctx.filter = 'blur(3px)';
          else if (fx === 'blur4') ctx.filter = 'blur(4px)';
          else if (fx === 'dark') ctx.filter = 'brightness(0.32)';
          else if (fx === 'very_dark') ctx.filter = 'brightness(0.28)';
          ctx.drawImage(bmp, 0, 0, w, h);
          ctx.filter = 'none';
          if (fx === 'glare') {
            ctx.fillStyle = 'rgba(255,255,255,0.88)';
            ctx.fillRect(0, 0, w, h);
          }
          bmp.close();
          const d = ctx.getImageData(0, 0, w, h).data;
          const u = new Uint8Array(d.buffer);
          let s = '';
          for (let i = 0; i < u.length; i += 0x8000) {
            s += String.fromCharCode(...u.subarray(i, i + 0x8000));
          }
          return { w, h, b64: btoa(s) };
        },
        { inputB64: b64, fx: tc.fx },
      );
      const rgba = new Uint8ClampedArray(Buffer.from(dec.b64, 'base64'));
      const r = analyzeClarityFromRgba(rgba, dec.w, dec.h, tc.mode);
      const ok = clarityMatches(tc.expect, r.passed, r.issues);
      if (ok) clarityPass += 1;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${tc.id.padEnd(28)} ${tc.mode.padEnd(8)} expect=${tc.expect.padEnd(16)} got=${(r.passed ? 'clear' : r.issues.join('+')).padEnd(20)} sharp=${String(r.metrics.sharpnessScore).padStart(3)}/${r.metrics.minSharpnessTarget} ed=${r.metrics.edgeDensity.toFixed(3)} luma=${r.metrics.meanLuma.toFixed(0).padStart(3)} p10=${String(r.metrics.p10Luma).padStart(3)} p90=${String(r.metrics.p90Luma).padStart(3)} br=${r.metrics.brightRatio.toFixed(2)}`,
      );
    }
    const clarityTotal = CLARITY_CASES.length + realClarityCases.length;
    console.log(`CLARITY SCORE: ${clarityPass}/${clarityTotal} (${((clarityPass / clarityTotal) * 100).toFixed(1)}%)\n`);

    console.log(`=== OCR + PH PII BENCHMARK (${OCR_CASES.length} synthetic documents, real dist/ + WASM) ===`);
    let totalExpected = 0;
    let totalCategoryHit = 0;
    let totalPixelCovered = 0;
    let totalPreservedOk = 0;
    let totalPreserved = 0;
    let negControlBoxes = 0;
    let negControlCases = 0;

    for (const tc of OCR_CASES) {
      const fx = await renderOcrFixture(helperPage, tc.id);
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();
      const t0 = Date.now();
      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator('button[data-mode="document"]').click();
        await page.locator('#gallery-input').setInputFiles({
          name: fx.name,
          mimeType: fx.mime,
          buffer: Buffer.from(fx.bytes),
        });
        await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
        await page.getByRole('button', { name: /^(continue to cover details|use anyway)$/i }).click();
        await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
        await page.locator('.ocr-inline-btn', { hasText: /scan again/i }).waitFor({
          state: 'visible',
          timeout: 35_000,
        });
        const elapsedMs = Date.now() - t0;

        const labels = (await page.locator('.suggestion-item').allTextContents()).map((t) =>
          t.replace(/(Covered|Kept)$/i, '').trim(),
        );

        await page.getByRole('button', { name: /preview clean photo/i }).click();
        await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.getByRole('button', { name: /save to phone/i }).click(),
        ]);
        const dlPath = await download.path();
        const outBytes = new Uint8Array(await readFile(dlPath!));
        const dec = await decodePngOrJpeg(helperPage, outBytes);

        if (tc.expectZero) {
          negControlBoxes += labels.length;
          negControlCases += 1;
          console.log(
            `${labels.length === 0 ? 'PASS' : 'FAIL'} ${tc.id.padEnd(28)} boxes=${labels.length} [${labels.join(', ')}] ${elapsedMs}ms`,
          );
        } else {
          const remaining = [...labels];
          let catHits = 0;
          let pxHits = 0;
          const missed: string[] = [];
          for (const exp of tc.expected) {
            const wantLabel = KIND_TO_LABEL[exp.kind];
            const idx = remaining.indexOf(wantLabel);
            if (idx >= 0) {
              catHits += 1;
              remaining.splice(idx, 1);
            } else {
              missed.push(exp.kind);
            }
            if (isBlackAt(dec, exp.probeX, exp.probeY)) {
              pxHits += 1;
            }
          }
          totalExpected += tc.expected.length;
          totalCategoryHit += catHits;
          totalPixelCovered += pxHits;

          const leakedClinical: string[] = [];
          for (const p of tc.preserveProbes) {
            totalPreserved += 1;
            if (!isBlackAt(dec, p.x, p.y)) {
              totalPreservedOk += 1;
            } else {
              leakedClinical.push(p.label);
            }
          }

          console.log(
            `${catHits === tc.expected.length && pxHits === tc.expected.length && leakedClinical.length === 0 ? 'PASS' : 'MISS'} ${tc.id.padEnd(28)} cat=${catHits}/${tc.expected.length} px=${pxHits}/${tc.expected.length} extra=[${remaining.join(',')}] missed=[${missed.join(',')}] overCovered=[${leakedClinical.join(',')}] ${elapsedMs}ms`,
          );
        }
      } finally {
        await ctx.close();
      }
    }

    console.log(
      `OCR SUMMARY: category_recall=${totalCategoryHit}/${totalExpected} (${((totalCategoryHit / Math.max(1, totalExpected)) * 100).toFixed(1)}%), pixel_covered=${totalPixelCovered}/${totalExpected} (${((totalPixelCovered / Math.max(1, totalExpected)) * 100).toFixed(1)}%), clinical_preserved=${totalPreservedOk}/${totalPreserved}, negative_control_fp=${negControlBoxes} (across ${negControlCases} negative controls)\n`,
    );

    console.log(`=== FACE DETECTION BENCHMARK (${FACE_CASES.length} cases, MediaPipe 0.10.18 CPU + WebGL2) ===`);
    const portraitPath = path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-portrait.jpg');
    const portraitBytes = new Uint8Array(await readFile(portraitPath));
    let facePass = 0;
    let faceFp = 0;

    for (const tc of FACE_CASES) {
      const fx = await renderFaceFixture(helperPage, tc.id, portraitBytes);
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();
      const t0 = Date.now();
      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator(`button[data-mode="${tc.mode}"]`).click();
        await page.locator('#gallery-input').setInputFiles({
          name: fx.name,
          mimeType: fx.mime,
          buffer: Buffer.from(fx.bytes),
        });
        await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
        await page.getByRole('button', { name: /^(continue to cover details|use anyway)$/i }).click();
        await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });

        if (tc.mode === 'document') {
          await page.locator('.ocr-inline-btn', { hasText: /scan again/i }).waitFor({
            state: 'visible',
            timeout: 35_000,
          });
          // Wait for sequential face scan triggered right after OCR completes
          await page.waitForFunction(
            () => {
              const btn = document.querySelector('.ocr-inline-btn');
              const spinner = document.querySelector('.ocr-panel .spinner');
              return Boolean(btn && /scan again/i.test(btn.textContent ?? '') && !spinner);
            },
            undefined,
            { timeout: 25_000 },
          );
        } else {
          await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
            state: 'visible',
            timeout: 25_000,
          });
        }
        const elapsedMs = Date.now() - t0;

        const faceItems = page.locator('.suggestion-item[data-source="face"]');
        const ocrItems = page.locator('.suggestion-item[data-source="ocr"]');
        const faceCount = await faceItems.count();
        const ocrCount = await ocrItems.count();

        let suggestedNotForced = true;
        for (let i = 0; i < faceCount; i += 1) {
          if ((await faceItems.nth(i).getAttribute('aria-pressed')) !== 'false') {
            suggestedNotForced = false;
          }
        }

        let burnedSolidBlack = true;
        if (tc.id === 'face-portrait-upright' && faceCount >= 1) {
          await faceItems.first().click();
          await page.getByRole('button', { name: /preview clean photo/i }).click();
          await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
          const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('button', { name: /save to phone/i }).click(),
          ]);
          const dlPath = await download.path();
          const outBytes = new Uint8Array(await readFile(dlPath!));
          const dec = await decodePngOrJpeg(helperPage, outBytes);
          burnedSolidBlack = isBlackAt(dec, 0.5, 0.45);
        }

        const ok =
          faceCount === tc.expectFaces &&
          suggestedNotForced &&
          burnedSolidBlack &&
          (tc.expectOcrMin === undefined || ocrCount >= tc.expectOcrMin);
        if (ok) facePass += 1;
        if (tc.expectFaces === 0) faceFp += faceCount;
        else if (faceCount > tc.expectFaces) faceFp += faceCount - tc.expectFaces;

        console.log(
          `${ok ? 'PASS' : 'FAIL'} ${tc.id.padEnd(32)} mode=${tc.mode.padEnd(8)} faces=${faceCount}/${tc.expectFaces} ocr=${ocrCount} unforced=${suggestedNotForced} black=${burnedSolidBlack} ${elapsedMs}ms`,
        );
      } finally {
        await ctx.close();
      }
    }
    console.log(`FACE SUMMARY: ${facePass}/${FACE_CASES.length} (${((facePass / FACE_CASES.length) * 100).toFixed(1)}%), false_positive_faces=${faceFp}\n`);

    console.log('=== PHOTOREALISTIC GENERATED STRESS BENCHMARK (4 images, real dist/ + WASM) ===');
    const photoCases: ReadonlyArray<{
      id: string;
      file: string;
      mode: PhotoMode;
      expectFaces: number;
      expectOcrKinds?: readonly string[];
    }> = [
      { id: 'photo-group-3-room', file: 'synthetic-group-room.jpg', mode: 'body', expectFaces: 3 },
      { id: 'photo-glasses-selfie', file: 'synthetic-glasses-selfie.jpg', mode: 'body', expectFaces: 1 },
      {
        id: 'photo-lab-paper',
        file: 'synthetic-lab-photo.jpg',
        mode: 'document',
        expectFaces: 0,
        expectOcrKinds: ['Name', 'Birth date', 'Phone number', 'ID number', 'Address'],
      },
      { id: 'photo-skin-forearm-nonface', file: 'synthetic-skin-forearm.jpg', mode: 'body', expectFaces: 0 },
    ];

    let photoPass = 0;
    for (const tc of photoCases) {
      const filePath = path.join(PROJECT_ROOT, 'tests', 'fixtures', tc.file);
      const bytes = await readFile(filePath);
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();
      const t0 = Date.now();
      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator(`button[data-mode="${tc.mode}"]`).click();
        await page.locator('#gallery-input').setInputFiles({
          name: tc.file,
          mimeType: 'image/jpeg',
          buffer: bytes,
        });
        await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
        const clarityBanner = (await page.locator('.clarity-banner-title').textContent()) ?? '';
        const clarityOk = /looks clear/i.test(clarityBanner);
        await page.getByRole('button', { name: /^(continue to cover details|use anyway)$/i }).click();
        await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });

        if (tc.mode === 'document') {
          await page.waitForFunction(
            () => {
              const btn = document.querySelector('.ocr-inline-btn');
              const spinner = document.querySelector('.ocr-panel .spinner');
              return Boolean(btn && /scan again/i.test(btn.textContent ?? '') && !spinner);
            },
            undefined,
            { timeout: 45_000 },
          );
        } else {
          await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
            state: 'visible',
            timeout: 25_000,
          });
        }
        const elapsedMs = Date.now() - t0;

        const faceItems = page.locator('.suggestion-item[data-source="face"]');
        const faceCount = await faceItems.count();
        let unforced = true;
        for (let i = 0; i < faceCount; i += 1) {
          if ((await faceItems.nth(i).getAttribute('aria-pressed')) !== 'false') {
            unforced = false;
          }
        }

        const ocrLabels = (await page.locator('.suggestion-item[data-source="ocr"]').allTextContents()).map((t) =>
          t.replace(/(Covered|Kept|Suggested)$/i, '').trim(),
        );
        const missingOcr: string[] = [];
        let ocrHit = 0;
        const ocrExpected = tc.expectOcrKinds?.length ?? 0;
        if (tc.expectOcrKinds) {
          const remaining = [...ocrLabels];
          for (const want of tc.expectOcrKinds) {
            const idx = remaining.indexOf(want);
            if (idx >= 0) {
              ocrHit += 1;
              remaining.splice(idx, 1);
            } else {
              missingOcr.push(want);
            }
          }
        }

        const ok =
          faceCount === tc.expectFaces &&
          unforced &&
          (tc.expectOcrKinds === undefined || ocrHit === ocrExpected);
        if (ok) photoPass += 1;

        const ocrInfo = tc.expectOcrKinds
          ? ` ocr=${ocrHit}/${ocrExpected} missed=[${missingOcr.join(',')}] got=[${ocrLabels.join(',')}]`
          : '';
        console.log(
          `${ok ? 'PASS' : 'FAIL'} ${tc.id.padEnd(28)} mode=${tc.mode.padEnd(8)} clarity=${clarityOk ? 'clear' : 'warn '} faces=${faceCount}/${tc.expectFaces} unforced=${unforced}${ocrInfo} ${elapsedMs}ms`,
        );
      } finally {
        await ctx.close();
      }
    }
    console.log(`PHOTOREALISTIC SUMMARY: ${photoPass}/${photoCases.length} (${((photoPass / photoCases.length) * 100).toFixed(1)}%)\n`);

    console.log('=== REAL-WORLD MESSY PHOTO STRESS BENCHMARK (4 brutal images, real dist/ + WASM) ===');
    const messyCases: ReadonlyArray<{
      id: string;
      file: string;
      mode: PhotoMode;
      expectFaces: number;
      expectOcrKinds?: readonly string[];
    }> = [
      {
        id: 'messy-thermal-receipt',
        file: 'messy-thermal-receipt.jpg',
        mode: 'document',
        expectFaces: 0,
        expectOcrKinds: ['Name', 'Phone number', 'ID number'],
      },
      {
        id: 'messy-laminated-id-glare',
        file: 'messy-laminated-id-glare.jpg',
        mode: 'document',
        expectFaces: 1,
        expectOcrKinds: ['Name', 'Birth date', 'ID number', 'Address'],
      },
      {
        id: 'messy-skewed-lab-7deg',
        file: 'messy-skewed-lab-7deg.jpg',
        mode: 'document',
        expectFaces: 0,
        expectOcrKinds: ['Name', 'Birth date', 'Phone number', 'ID number'],
      },
      {
        id: 'messy-dim-group-clutter',
        file: 'messy-dim-group-clutter.jpg',
        mode: 'body',
        expectFaces: 3,
      },
    ];

    let messyPass = 0;
    for (const tc of messyCases) {
      const filePath = path.join(PROJECT_ROOT, 'tests', 'fixtures', tc.file);
      const bytes = await readFile(filePath);
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();
      const t0 = Date.now();
      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator(`button[data-mode="${tc.mode}"]`).click();
        await page.locator('#gallery-input').setInputFiles({
          name: tc.file,
          mimeType: 'image/jpeg',
          buffer: bytes,
        });
        await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
        const clarityBanner = (await page.locator('.clarity-banner-title').textContent()) ?? '';
        const clarityOk = /looks clear/i.test(clarityBanner);
        await page.getByRole('button', { name: /^(continue to cover details|use anyway)$/i }).click();
        await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });

        if (tc.mode === 'document') {
          await page.waitForFunction(
            () => {
              const btn = document.querySelector('.ocr-inline-btn');
              const spinner = document.querySelector('.ocr-panel .spinner');
              return Boolean(btn && /scan again/i.test(btn.textContent ?? '') && !spinner);
            },
            undefined,
            { timeout: 45_000 },
          );
        } else {
          await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
            state: 'visible',
            timeout: 25_000,
          });
        }
        const elapsedMs = Date.now() - t0;

        const faceItems = page.locator('.suggestion-item[data-source="face"]');
        const faceCount = await faceItems.count();
        let unforced = true;
        for (let i = 0; i < faceCount; i += 1) {
          if ((await faceItems.nth(i).getAttribute('aria-pressed')) !== 'false') {
            unforced = false;
          }
        }

        const ocrLabels = (await page.locator('.suggestion-item[data-source="ocr"]').allTextContents()).map((t) =>
          t.replace(/(Covered|Kept|Suggested)$/i, '').trim(),
        );
        const missingOcr: string[] = [];
        let ocrHit = 0;
        const ocrExpected = tc.expectOcrKinds?.length ?? 0;
        if (tc.expectOcrKinds) {
          const remaining = [...ocrLabels];
          for (const want of tc.expectOcrKinds) {
            const idx = remaining.indexOf(want);
            if (idx >= 0) {
              ocrHit += 1;
              remaining.splice(idx, 1);
            } else {
              missingOcr.push(want);
            }
          }
        }

        const ok =
          faceCount === tc.expectFaces &&
          unforced &&
          (tc.expectOcrKinds === undefined || ocrHit === ocrExpected);
        if (ok) messyPass += 1;

        const ocrInfo = tc.expectOcrKinds
          ? ` ocr=${ocrHit}/${ocrExpected} missed=[${missingOcr.join(',')}] got=[${ocrLabels.join(',')}]`
          : '';
        console.log(
          `${ok ? 'PASS' : 'FAIL'} ${tc.id.padEnd(28)} mode=${tc.mode.padEnd(8)} clarity=${clarityOk ? 'clear' : 'warn '} faces=${faceCount}/${tc.expectFaces} unforced=${unforced}${ocrInfo} ${elapsedMs}ms`,
        );
      } finally {
        await ctx.close();
      }
    }
    console.log(`MESSY REAL-WORLD SUMMARY: ${messyPass}/${messyCases.length} (${((messyPass / messyCases.length) * 100).toFixed(1)}%)\n`);
  } finally {
    await browser?.close();
    if (!serverProc.killed) serverProc.kill('SIGTERM');
  }
}

void main();
