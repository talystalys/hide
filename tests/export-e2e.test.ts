import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inspectJpegMetadata, isCleanJpegExport } from '../src/core/exif';
import type { ExifOrientation } from '../src/types';
import {
  buildCommentSegment,
  buildExifApp1Segment,
  buildXmpApp1Segment,
  injectJpegSegments,
} from './fixture-builder';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;

interface NormalizedDrag {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

async function generateQuadrantJpeg(
  page: Page,
  uprightWidth: number,
  uprightHeight: number,
  exifOrientation: ExifOrientation,
): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(
    async ({ w, h, orientation }) => {
      const upright = document.createElement('canvas');
      upright.width = w;
      upright.height = h;
      const uctx = upright.getContext('2d')!;
      const hw = w / 2;
      const hh = h / 2;
      uctx.fillStyle = 'rgb(220, 40, 40)';
      uctx.fillRect(0, 0, hw, hh);
      uctx.fillStyle = 'rgb(40, 180, 60)';
      uctx.fillRect(hw, 0, hw, hh);
      uctx.fillStyle = 'rgb(40, 80, 220)';
      uctx.fillRect(0, hh, hw, hh);
      uctx.fillStyle = 'rgb(230, 210, 40)';
      uctx.fillRect(hw, hh, hw, hh);

      const swapped = orientation >= 5 && orientation <= 8;
      const raw = document.createElement('canvas');
      raw.width = swapped ? h : w;
      raw.height = swapped ? w : h;
      const rctx = raw.getContext('2d')!;

      switch (orientation) {
        case 3:
          rctx.transform(-1, 0, 0, -1, raw.width, raw.height);
          break;
        case 6:
          rctx.transform(0, -1, 1, 0, 0, raw.height);
          break;
        case 8:
          rctx.transform(0, 1, -1, 0, raw.width, 0);
          break;
        default:
          break;
      }

      rctx.drawImage(upright, 0, 0);
      return raw.toDataURL('image/jpeg', 0.92);
    },
    { w: uprightWidth, h: uprightHeight, orientation: exifOrientation },
  );

  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function generateCleanClinicalDocJpeg(page: Page): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 900, 600);
    ctx.fillStyle = 'rgb(15, 92, 92)';
    ctx.fillRect(0, 0, 900, 90);
    ctx.fillStyle = '#111111';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('CLINICAL SUMMARY', 80, 180);
    ctx.font = '28px sans-serif';
    ctx.fillText('Hemoglobin: 13.8 g/dL', 80, 270);
    ctx.fillText('WBC: 6.4   Platelets: 240 K/uL', 80, 330);
    ctx.fillText('Report Date: 2026-12-20', 80, 390);
    return c.toDataURL('image/jpeg', 0.94);
  });
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function generateSyntheticPhLabReportPng(page: Page): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 900;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 1200, 900);
    ctx.fillStyle = 'rgb(15, 92, 92)';
    ctx.fillRect(0, 0, 1200, 95);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText('SYNTHETIC LABORATORY RESULT', 60, 62);

    ctx.fillStyle = '#000000';
    ctx.font = '32px sans-serif';
    ctx.fillText('Patient Name: JUAN DELA CRUZ', 60, 190);
    ctx.fillText('Birth Date: 04/12/1990', 60, 265);
    ctx.fillText('Mobile: 0917-555-0199', 60, 340);
    ctx.fillText('Email: juan.cruz@example.ph', 60, 415);
    ctx.fillText('PhilHealth: 12-345678901-2', 60, 490);
    ctx.fillText('Address: 45 Mabini St, Quezon City', 60, 565);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(60, 625);
    ctx.lineTo(1140, 625);
    ctx.stroke();

    ctx.fillText('Hemoglobin: 13.8 g/dL', 60, 700);
    ctx.fillText('Report Date: 2026-12-20', 60, 775);
    return c.toDataURL('image/png');
  });
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function generateSyntheticDocumentJpeg(
  page: Page,
  blurPx = 0,
  opts: { textColor?: string; bgColor?: string; noiseAmp?: number } = {},
): Promise<Uint8Array> {
  const textColor = opts.textColor ?? '#000000';
  const bgColor = opts.bgColor ?? '#FFFFFF';
  const noiseAmp = opts.noiseAmp ?? 0;
  const dataUrl = await page.evaluate(
    ({ blur, tc, bg, noise }) => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 600;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 800, 600);
      if (blur > 0) {
        ctx.filter = `blur(${blur}px)`;
      }
      ctx.fillStyle = 'rgb(15, 92, 92)';
      ctx.fillRect(0, 0, 800, 100);
      ctx.fillStyle = tc;
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('SYNTHETIC LAB REPORT', 120, 180);
      ctx.fillText('0917-555-0199', 180, 290);
      ctx.fillText('JUAN DELA CRUZ', 180, 345);
      ctx.font = '28px sans-serif';
      ctx.fillText('Hemoglobin: 13.8 g/dL   WBC: 6.4', 120, 440);
      ctx.fillText('Platelets: 240 K/uL   Date: 2026-12-20', 120, 495);
      ctx.filter = 'none';
      if (noise > 0) {
        const img = ctx.getImageData(0, 0, 800, 600);
        let seed = 4242;
        const rand = () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return (seed / 0xffffffff) * 2 - 1;
        };
        for (let i = 0; i < img.data.length; i += 4) {
          const n = Math.round(rand() * noise);
          img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
          img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
          img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
        }
        ctx.putImageData(img, 0, 0);
      }
      return c.toDataURL('image/jpeg', 0.94);
    },
    { blur: blurPx, tc: textColor, bg: bgColor, noise: noiseAmp },
  );
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function generateDarkBodyJpeg(page: Page): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgb(18, 12, 10)';
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = 'rgb(28, 18, 14)';
    ctx.beginPath();
    ctx.arc(320, 240, 90, 0, Math.PI * 2);
    ctx.fill();
    return c.toDataURL('image/jpeg', 0.9);
  });
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function generateDifferentialPair(
  page: Page,
  variant: 'text' | 'stripes',
): Promise<Uint8Array> {
  const dataUrl = await page.evaluate((mode) => {
    const w = 600;
    const h = 400;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = '#F2F4F7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgb(24, 110, 110)';
    ctx.fillRect(0, 0, w, 64);
    ctx.fillStyle = 'rgb(40, 80, 140)';
    ctx.fillRect(24, 340, 552, 36);

    const sx = Math.round(w * 0.22);
    const sy = Math.round(h * 0.32);
    const sw = Math.round(w * 0.56);
    const sh = Math.round(h * 0.36);

    if (mode === 'text') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#000000';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('SECRET', sx + 20, sy + 56);
      ctx.fillText('0917-123-4567', sx + 20, sy + 108);
    } else {
      ctx.fillStyle = 'rgb(255, 0, 0)';
      ctx.fillRect(sx, sy, sw / 3, sh);
      ctx.fillStyle = 'rgb(255, 255, 0)';
      ctx.fillRect(sx + sw / 3, sy, sw / 3, sh);
      ctx.fillStyle = 'rgb(0, 255, 255)';
      ctx.fillRect(sx + (2 * sw) / 3, sy, sw / 3, sh);
    }

    return c.toDataURL('image/png');
  }, variant);
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

interface DecodedImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Decodes JPEG bytes with `imageOrientation: 'none'` and returns compact base64
 * transferred cleanly over Playwright IPC (much faster than JSON number arrays).
 */
async function decodeStoredImage(
  page: Page,
  jpegBytes: Uint8Array,
): Promise<DecodedImage> {
  const base64 = Buffer.from(jpegBytes).toString('base64');
  const result = await page.evaluate(async (b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    const blob = new Blob([arr], { type: 'image/jpeg' });
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = new Uint8Array(img.data.buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      width: canvas.width,
      height: canvas.height,
      rgbaBase64: btoa(binary),
    };
  }, base64);

  return {
    width: result.width,
    height: result.height,
    data: new Uint8Array(Buffer.from(result.rgbaBase64, 'base64')),
  };
}

function samplePixel(img: DecodedImage, x: number, y: number): [number, number, number] {
  const idx = (Math.floor(y) * img.width + Math.floor(x)) * 4;
  return [img.data[idx] ?? 0, img.data[idx + 1] ?? 0, img.data[idx + 2] ?? 0];
}

function expectRgbClose(
  actual: [number, number, number],
  expected: [number, number, number],
  tolerance = 35,
): void {
  expect(Math.abs(actual[0] - expected[0])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[1] - expected[1])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[2] - expected[2])).toBeLessThanOrEqual(tolerance);
}

async function advancePastClarity(page: Page): Promise<string> {
  await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
  const text = (await page.textContent('main')) ?? '';
  const proceedBtn = page.getByRole('button', {
    name: /^(continue to cover details|use anyway)$/i,
  });
  await proceedBtn.click();
  return text;
}

async function waitForCoverCanvasReady(page: Page) {
  const canvas = page.locator('.cover-canvas');
  await canvas.waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('.cover-canvas');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 120 && r.height >= 80;
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Cover canvas bounding box missing');
  return { canvas, box };
}

async function dragNormalizedOnCanvas(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
  drag: NormalizedDrag,
): Promise<void> {
  const startX = box.x + drag.x1 * box.width;
  const startY = box.y + drag.y1 * box.height;
  const endX = box.x + drag.x2 * box.width;
  const endY = box.y + drag.y2 * box.height;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 6 });
  await page.mouse.up();
}

async function waitForServer(url: string, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Retry until ready.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Preview server did not become ready at ${url}`);
}

describe('Step 1–3 E2E: clean export, orientation, clarity check, manual covering, CSP, and privacy', () => {
  let serverProc: ChildProcess;
  let browser: Browser;
  let helperPage: Page;

  beforeAll(async () => {
    const viteBin = path.join(PROJECT_ROOT, 'node_modules', '.bin', 'vite');
    serverProc = spawn(
      viteBin,
      ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
      { cwd: PROJECT_ROOT, stdio: 'pipe' },
    );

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

    const helperContext = await browser.newContext();
    helperPage = await helperContext.newPage();
    await helperPage.setContent('<!doctype html><html><body></body></html>');
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
  });

  async function runExportFlow(
    mode: 'body' | 'document',
    fileName: string,
    fileBytes: Uint8Array,
    mimeType = 'image/jpeg',
    boxesToDraw: NormalizedDrag[] = [],
  ): Promise<{
    downloadedName: string;
    downloadedBytes: Uint8Array;
    clarityText: string;
    externalRequests: string[];
    consoleErrors: string[];
    pageErrors: string[];
    cspViolations: string[];
    visibleText: string;
    storageCounts: { local: number; session: number; idbCount: number };
  }> {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        const parsed = new URL(url);
        if (parsed.origin !== BASE_URL) {
          externalRequests.push(url);
        }
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Screen 1: Bilingual language selector + urgent care notice
      const langText = await page.textContent('body');
      expect(langText?.toLowerCase()).toContain('urgent symptoms');
      expect(langText?.toLowerCase()).toContain('emergency');
      await page.locator('button[data-lang="en"]').click();

      const modeText = await page.textContent('body');
      expect(modeText?.toLowerCase()).toContain('urgent symptoms');
      expect(modeText?.toLowerCase()).toContain('do not wait');

      await page.locator(`button[data-mode="${mode}"]`).click();
      await page.locator('#gallery-input').waitFor({ state: 'attached' });

      await page.locator('#gallery-input').setInputFiles({
        name: fileName,
        mimeType,
        buffer: Buffer.from(fileBytes),
      });

      // Step 3: Clarity screen
      const clarityText = await advancePastClarity(page);

      // Step 4: Cover screen (skip OCR in generic export/rotation tests unless explicitly testing OCR)
      const { box } = await waitForCoverCanvasReady(page);
      const skipBtn = page.getByRole('button', { name: /skip scan/i });
      if (await skipBtn.isVisible().catch(() => false)) {
        // Scan may finish immediately now that WASM is prefetched; handleExportPreview also aborts safely.
        await skipBtn.click({ timeout: 2000 }).catch(() => {});
      }
      for (const drag of boxesToDraw) {
        await dragNormalizedOnCanvas(page, box, drag);
      }

      await page.getByRole('button', { name: /preview clean photo/i }).click();

      // Step 5: Preview screen
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      const visibleText = (await page.textContent('body')) ?? '';

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);

      const downloadedName = download.suggestedFilename();
      const downloadPath = await download.path();
      if (!downloadPath) throw new Error('Download path missing');
      const downloadedBytes = new Uint8Array(await readFile(downloadPath));

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          const dbs = await indexedDB.databases();
          idbCount = dbs.length;
        }
        return {
          local: localStorage.length,
          session: sessionStorage.length,
          idbCount,
        };
      });

      return {
        downloadedName,
        downloadedBytes,
        clarityText,
        externalRequests,
        consoleErrors,
        pageErrors,
        cspViolations,
        visibleText,
        storageCounts,
      };
    } finally {
      await context.close();
    }
  }

  it('shows ver. 1.3.1 in header and opens the Update Log dialog without CSP errors', async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      const verBtn = page.getByRole('button', { name: /version 1\.3\.1/i });
      await verBtn.waitFor({ state: 'visible' });
      expect(await verBtn.textContent()).toBe('ver. 1.3.1');

      await verBtn.click();
      const dialog = page.locator('dialog.log-dialog');
      await dialog.waitFor({ state: 'visible' });
      const dialogText = (await dialog.textContent()) ?? '';
      expect(dialogText).toContain('Update log');
      expect(dialogText).toContain('ver. 1.3.1');
      expect(dialogText).toContain('ver. 1.3.0');
      expect(dialogText).toContain('ver. 1.2.1');
      expect(dialogText).toContain('ver. 1.2.0');
      expect(dialogText).toContain('ver. 1.1.0');
      expect(dialogText).toContain('ver. 1.0.1');
      expect(dialogText).toContain('ver. 1.0.0');
      expect(dialogText).toContain('ver. 0.6.0');
      expect(dialogText).toContain('ver. 0.5.0');
      expect(dialogText).toContain('ver. 0.4.1');
      expect(dialogText).toContain('ver. 0.4.0');
      expect(dialogText).toContain('ver. 0.3.1');
      expect(dialogText).toContain('ver. 0.3.0');
      expect(dialogText).toContain('ver. 0.2.0');
      expect(dialogText).toContain('ver. 0.1.0');

      await dialog.getByRole('button', { name: /^close$/i }).click();
      await dialog.waitFor({ state: 'hidden' });

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(consoleErrors).toEqual([]);
      expect(cspViolations).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it('serves PWA manifest and service worker with HTTP 200', async () => {
    const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
    expect(manifestRes.status).toBe(200);
    const manifest = (await manifestRes.json()) as { short_name: string };
    expect(manifest.short_name).toBe('Hide');

    const swRes = await fetch(`${BASE_URL}/sw.js`);
    expect(swRes.status).toBe(200);

    const htmlRes = await fetch(`${BASE_URL}/`);
    expect(htmlRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    const html = await htmlRes.text();
    expect(html).toContain('http-equiv="Content-Security-Policy"');
  });

  it('marks a sharp synthetic lab document as clear and lets user continue', async () => {
    const sharpDoc = await generateSyntheticDocumentJpeg(helperPage, 0);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'sharp-lab.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(sharpDoc),
      });

      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 10_000 });
      const text = (await page.textContent('main')) ?? '';
      expect(text).toContain('Photo looks clear enough to check');
      expect(text.toLowerCase()).not.toMatch(/\bsafe\b/);

      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await waitForCoverCanvasReady(page);
    } finally {
      await context.close();
    }
  });

  it('passes a faint low-contrast sharp receipt on clarity check', async () => {
    const faintDoc = await generateSyntheticDocumentJpeg(helperPage, 0, {
      textColor: '#888888',
      bgColor: '#ECECE8',
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'faint-receipt.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(faintDoc),
      });

      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 10_000 });
      expect((await page.textContent('main')) ?? '').toContain(
        'Photo looks clear enough to check',
      );
    } finally {
      await context.close();
    }
  });

  it('flags a blurry + ISO-grain document and expands Show check details readout', async () => {
    const noisyBlurDoc = await generateSyntheticDocumentJpeg(helperPage, 5, {
      noiseAmp: 14,
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'blurry-noisy-lab.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(noisyBlurDoc),
      });

      await page.locator('.clarity-banner-warn').waitFor({ state: 'visible', timeout: 10_000 });
      expect((await page.textContent('main')) ?? '').toContain('Looks blurry');

      // Closed by default; clicking expands exact diagnostic numbers
      const details = page.locator('details.clarity-details');
      expect(await details.getAttribute('open')).toBeNull();
      await page.locator('summary.clarity-details-summary').click();
      expect(await details.getAttribute('open')).not.toBeNull();
      const metricsText = (await details.textContent()) ?? '';
      expect(metricsText).toContain('Sharpness');
      expect(metricsText).toContain('/ 100');
      expect(metricsText).toContain('Brightness');

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);
    } finally {
      await context.close();
    }
  });

  it('flags a blurry synthetic lab document with plain tip and allows Use anyway export', async () => {
    const blurryDoc = await generateSyntheticDocumentJpeg(helperPage, 6);
    const res = await runExportFlow('document', 'blurry-lab.jpg', blurryDoc);

    expect(res.clarityText).toContain('This photo may be hard to read');
    expect(res.clarityText).toContain('Looks blurry');
    expect(res.clarityText.toLowerCase()).not.toContain('laplacian');
    expect(res.clarityText.toLowerCase()).not.toContain('nothing found');
    expect(res.externalRequests).toEqual([]);
    expect(res.cspViolations).toEqual([]);
    expect(res.consoleErrors).toEqual([]);
    expect(isCleanJpegExport(inspectJpegMetadata(res.downloadedBytes))).toBe(true);
  });

  it('flags a dark body photo, supports Retake back to capture, and allows Use anyway', async () => {
    const darkBody = await generateDarkBodyJpeg(helperPage);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="body"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'dark-body.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(darkBody),
      });

      await page.locator('.clarity-banner-warn').waitFor({ state: 'visible', timeout: 10_000 });
      const text = (await page.textContent('main')) ?? '';
      expect(text).toContain('Too dark');
      expect(text).toContain('How to fix it');

      await page.getByRole('button', { name: /retake or choose another/i }).click();
      await page.locator('#gallery-input').waitFor({ state: 'attached' });

      await page.locator('#gallery-input').setInputFiles({
        name: 'dark-body-2.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(darkBody),
      });
      await page.locator('.clarity-banner-warn').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /use anyway/i }).click();
      await waitForCoverCanvasReady(page);
    } finally {
      await context.close();
    }
  });

  it('strips EXIF, GPS, XMP, and COM and rotates Orientation=6 (90 CW) upright', async () => {
    const raw = await generateQuadrantJpeg(helperPage, 400, 600, 6);
    const tagged = injectJpegSegments(raw, [
      buildExifApp1Segment({ orientation: 6, includeGps: true, littleEndian: true }),
      buildXmpApp1Segment('Juan Dela Cruz Synthetic'),
      buildCommentSegment('PRIVATE-TEST-COMMENT'),
    ]);

    const res = await runExportFlow('body', 'IMG_SECRET_MANILA_GPS.jpg', tagged);

    expect(res.externalRequests).toEqual([]);
    expect(res.consoleErrors).toEqual([]);
    expect(res.pageErrors).toEqual([]);
    expect(res.cspViolations).toEqual([]);
    expect(res.storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    expect(res.downloadedName).toBe('hide-photo-clean.jpg');

    const lowerText = res.visibleText.toLowerCase();
    expect(lowerText).toContain('please check the photo yourself');
    expect(lowerText).not.toContain('nothing found');
    expect(lowerText).not.toMatch(/\bsafe\b/);

    expect(isCleanJpegExport(inspectJpegMetadata(res.downloadedBytes))).toBe(true);

    const decoded = await decodeStoredImage(helperPage, res.downloadedBytes);
    expect(decoded.width).toBe(400);
    expect(decoded.height).toBe(600);
    expectRgbClose(samplePixel(decoded, 100, 150), [220, 40, 40]);
    expectRgbClose(samplePixel(decoded, 300, 150), [40, 180, 60]);
    expectRgbClose(samplePixel(decoded, 100, 450), [40, 80, 220]);
    expectRgbClose(samplePixel(decoded, 300, 450), [230, 210, 40]);
  }, 20_000);

  it('rotates Orientation=3 (180 deg) upright and strips metadata', async () => {
    const raw = await generateQuadrantJpeg(helperPage, 600, 400, 3);
    const tagged = injectJpegSegments(raw, [
      buildExifApp1Segment({ orientation: 3, includeGps: true, littleEndian: false }),
    ]);

    const res = await runExportFlow('body', 'rotated-180.jpg', tagged);
    expect(isCleanJpegExport(inspectJpegMetadata(res.downloadedBytes))).toBe(true);

    const decoded = await decodeStoredImage(helperPage, res.downloadedBytes);
    expect(decoded.width).toBe(600);
    expect(decoded.height).toBe(400);
    expectRgbClose(samplePixel(decoded, 150, 100), [220, 40, 40]);
    expectRgbClose(samplePixel(decoded, 450, 100), [40, 180, 60]);
    expectRgbClose(samplePixel(decoded, 150, 300), [40, 80, 220]);
    expectRgbClose(samplePixel(decoded, 450, 300), [230, 210, 40]);
  }, 20_000);

  it('rotates Orientation=8 (270 CW) upright and strips metadata', async () => {
    const raw = await generateQuadrantJpeg(helperPage, 400, 600, 8);
    const tagged = injectJpegSegments(raw, [
      buildExifApp1Segment({ orientation: 8, includeGps: false, littleEndian: true }),
    ]);

    const res = await runExportFlow('body', 'rotated-270.jpg', tagged);
    expect(isCleanJpegExport(inspectJpegMetadata(res.downloadedBytes))).toBe(true);

    const decoded = await decodeStoredImage(helperPage, res.downloadedBytes);
    expect(decoded.width).toBe(400);
    expect(decoded.height).toBe(600);
    expectRgbClose(samplePixel(decoded, 100, 150), [220, 40, 40]);
    expectRgbClose(samplePixel(decoded, 300, 150), [40, 180, 60]);
    expectRgbClose(samplePixel(decoded, 100, 450), [40, 80, 220]);
    expectRgbClose(samplePixel(decoded, 300, 450), [230, 210, 40]);
  }, 20_000);

  it('downscales oversized 4000x3000 JPEG to maxEdge 1600 (document) and 1280 (body)', async () => {
    const oversized = await generateQuadrantJpeg(helperPage, 4000, 3000, 1);

    const docRes = await runExportFlow('document', 'lab-4k.jpg', oversized);
    expect(docRes.downloadedName).toBe('hide-document-clean.jpg');
    expect(isCleanJpegExport(inspectJpegMetadata(docRes.downloadedBytes))).toBe(true);
    const docDecoded = await decodeStoredImage(helperPage, docRes.downloadedBytes);
    expect(docDecoded.width).toBe(1600);
    expect(docDecoded.height).toBe(1200);

    const bodyRes = await runExportFlow('body', 'skin-4k.jpg', oversized);
    expect(bodyRes.downloadedName).toBe('hide-photo-clean.jpg');
    expect(isCleanJpegExport(inspectJpegMetadata(bodyRes.downloadedBytes))).toBe(true);
    const bodyDecoded = await decodeStoredImage(helperPage, bodyRes.downloadedBytes);
    expect(bodyDecoded.width).toBe(1280);
    expect(bodyDecoded.height).toBe(960);
  }, 25_000);

  it('burns manual cover solidly as pure RGB(0,0,0) and supports Undo', async () => {
    const docBytes = await generateSyntheticDocumentJpeg(helperPage, 0);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'synthetic-lab.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(docBytes),
      });

      await advancePastClarity(page);

      const { box } = await waitForCoverCanvasReady(page);
      const skipBtn = page.getByRole('button', { name: /skip scan/i });
      if (await skipBtn.isVisible().catch(() => false)) {
        // Scan may finish immediately now that WASM is prefetched; handleExportPreview also aborts safely.
        await skipBtn.click({ timeout: 2000 }).catch(() => {});
      }
      expect(await page.textContent('.cover-status-row')).toContain('No covers added yet');

      await dragNormalizedOnCanvas(page, box, { x1: 0.15, y1: 0.4, x2: 0.85, y2: 0.62 });
      expect(await page.textContent('.cover-status-row')).toContain('1 area covered');

      await dragNormalizedOnCanvas(page, box, { x1: 0.1, y1: 0.02, x2: 0.9, y2: 0.14 });
      expect(await page.textContent('.cover-status-row')).toContain('2 areas covered');

      await page.getByRole('button', { name: /^undo$/i }).click();
      expect(await page.textContent('.cover-status-row')).toContain('1 area covered');

      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.textContent('.meta-card')).toContain('1 area covered solid black');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));

      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);
      const decoded = await decodeStoredImage(helperPage, outBytes);
      expect(decoded.width).toBe(800);
      expect(decoded.height).toBe(600);

      const xStart = Math.ceil(0.15 * 800) + 10;
      const xEnd = Math.floor(0.85 * 800) - 10;
      const yStart = Math.ceil(0.4 * 600) + 10;
      const yEnd = Math.floor(0.62 * 600) - 10;
      let nonZeroCount = 0;
      for (let y = yStart; y <= yEnd; y += 2) {
        for (let x = xStart; x <= xEnd; x += 2) {
          const [r, g, b] = samplePixel(decoded, x, y);
          if (r !== 0 || g !== 0 || b !== 0) {
            nonZeroCount += 1;
          }
        }
      }
      expect(nonZeroCount).toBe(0);
      expectRgbClose(samplePixel(decoded, 400, 48), [15, 92, 92], 20);

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);
    } finally {
      await context.close();
    }
  }, 20_000);

  it('proves zero pixel leakage between two different secrets under the same solid cover', async () => {
    const imgText = await generateDifferentialPair(helperPage, 'text');
    const imgStripes = await generateDifferentialPair(helperPage, 'stripes');
    const cover: NormalizedDrag = { x1: 0.2, y1: 0.3, x2: 0.8, y2: 0.7 };

    const resA = await runExportFlow('document', 'diff-text.png', imgText, 'image/png', [cover]);
    const resB = await runExportFlow(
      'document',
      'diff-stripes.png',
      imgStripes,
      'image/png',
      [cover],
    );

    expect(isCleanJpegExport(inspectJpegMetadata(resA.downloadedBytes))).toBe(true);
    expect(isCleanJpegExport(inspectJpegMetadata(resB.downloadedBytes))).toBe(true);
    expect(resA.cspViolations).toEqual([]);
    expect(resB.cspViolations).toEqual([]);

    const decA = await decodeStoredImage(helperPage, resA.downloadedBytes);
    const decB = await decodeStoredImage(helperPage, resB.downloadedBytes);

    expect(decA.width).toBe(decB.width);
    expect(decA.height).toBe(decB.height);

    let maxDiff = 0;
    for (let i = 0; i < decA.data.length; i += 1) {
      const diff = Math.abs((decA.data[i] ?? 0) - (decB.data[i] ?? 0));
      if (diff > maxDiff) maxDiff = diff;
    }
    expect(maxDiff).toBe(0);
  }, 20_000);

  it('preserves covers when navigating Back from Preview, then supports tap-to-select and Remove cover', async () => {
    const docBytes = await generateSyntheticDocumentJpeg(helperPage, 0);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'back-test.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(docBytes),
      });

      await advancePastClarity(page);

      const { box } = await waitForCoverCanvasReady(page);
      const skipBtn = page.getByRole('button', { name: /skip scan/i });
      if (await skipBtn.isVisible().catch(() => false)) {
        // Scan may finish immediately now that WASM is prefetched; handleExportPreview also aborts safely.
        await skipBtn.click({ timeout: 2000 }).catch(() => {});
      }
      await dragNormalizedOnCanvas(page, box, { x1: 0.2, y1: 0.35, x2: 0.8, y2: 0.65 });
      expect(await page.textContent('.cover-status-row')).toContain('1 area covered');

      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });

      await page.getByRole('button', { name: /^back$/i }).click();
      const { box: box2 } = await waitForCoverCanvasReady(page);
      expect(await page.textContent('.cover-status-row')).toContain('1 area covered');

      await page.mouse.click(box2.x + 0.5 * box2.width, box2.y + 0.5 * box2.height);
      const removeBtn = page.getByRole('button', { name: /remove cover/i });
      expect(await removeBtn.isDisabled()).toBe(false);

      await removeBtn.click();
      expect(await page.textContent('.cover-status-row')).toContain('No covers added yet');
      expect(await removeBtn.isDisabled()).toBe(true);
    } finally {
      await context.close();
    }
  }, 20_000);

  it('runs self-hosted Tesseract OCR on a synthetic PH lab report with zero leaks and tap-to-toggle', async () => {
    const labBytes = await generateSyntheticPhLabReportPng(helperPage);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const allConsoleText: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== BASE_URL) {
          externalRequests.push(url);
        }
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      allConsoleText.push(text);
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'ph-lab-synthetic.png',
        mimeType: 'image/png',
        buffer: Buffer.from(labBytes),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);

      // Wait for OCR worker to finish (up to 35s in headless Chromium)
      await page.locator('.ocr-inline-btn', { hasText: /scan again/i }).waitFor({
        state: 'visible',
        timeout: 35_000,
      });

      const suggestionItems = page.locator('.suggestion-item');
      const labels = await suggestionItems.allTextContents();
      const joinedLabels = labels.join(' | ');
      // Log category labels only (zero PII strings) for honest recall reporting
      console.log('OCR_DETECTED_CATEGORIES:', joinedLabels);

      expect(labels.length).toBeGreaterThanOrEqual(5);
      expect(joinedLabels).toContain('Phone number');
      expect(joinedLabels).toContain('Email address');
      expect(joinedLabels).toContain('ID number');
      expect(joinedLabels).toContain('Name');

      // Test tap-to-toggle: switch first item to Kept, then back to Covered
      const beforeStatus = (await page.textContent('.cover-status-row')) ?? '';
      expect(beforeStatus).toContain('6 areas covered');
      await suggestionItems.first().click();
      expect(await suggestionItems.first().textContent()).toContain('Kept');
      const afterKeepStatus = (await page.textContent('.cover-status-row')) ?? '';
      expect(afterKeepStatus).toContain('5 areas covered');

      await suggestionItems.first().click();
      expect(await suggestionItems.first().textContent()).toContain('Covered');
      expect(await page.textContent('.cover-status-row')).toContain('6 areas covered');

      // Export and confirm solid black pixels over phone line & intact clinical value area
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));
      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);

      const decoded = await decodeStoredImage(helperPage, outBytes);
      // Mobile number value "0917-555-0199" sits around x=260..420, y=325..340 on 1200x900
      expectRgbClose(samplePixel(decoded, 320, 330), [0, 0, 0], 0);
      // Clinical header teal bar at y=20 stays uncovered
      expectRgbClose(samplePixel(decoded, 600, 20), [15, 92, 92], 20);

      // Security & privacy checks
      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      const combinedLogs = allConsoleText.join('\n').toLowerCase();
      expect(combinedLogs).not.toContain('juan');
      expect(combinedLogs).not.toContain('0917');
      expect(combinedLogs).not.toContain('example.ph');

      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          idbCount = (await indexedDB.databases()).length;
        }
        return {
          local: localStorage.length,
          session: sessionStorage.length,
          idbCount,
        };
      });
      expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    } finally {
      await context.close();
    }
  }, 45_000);

  it('uses honest copy on a clinical-only document without saying "safe" or "nothing found"', async () => {
    const cleanDoc = await generateCleanClinicalDocJpeg(helperPage);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'clinical-only.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(cleanDoc),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);
      await page.locator('.ocr-inline-btn', { hasText: /scan again/i }).waitFor({
        state: 'visible',
        timeout: 35_000,
      });

      const text = ((await page.textContent('main')) ?? '').toLowerCase();
      expect(text).toContain('please check the photo yourself');
      expect(text).not.toContain('nothing found');
      expect(text).not.toMatch(/\bsafe\b/);
    } finally {
      await context.close();
    }
  }, 45_000);

  it('detects a face on a fictional portrait with self-hosted MediaPipe, never forces covering, and burns solid black when tapped', async () => {
    const portraitPath = path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-portrait.jpg');
    const portraitBytes = new Uint8Array(await readFile(portraitPath));

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== BASE_URL) {
          externalRequests.push(url);
        }
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="body"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'fictional-portrait.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(portraitBytes),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);

      const t0 = Date.now();
      // Wait until face detection finishes (Skip scan button disappears / replaced by Scan for text)
      await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
        state: 'visible',
        timeout: 25_000,
      });
      console.log(`FACE_DETECTION_MS: ${Date.now() - t0}`);

      const faceRow = page.locator('.suggestion-item[data-source="face"]');
      expect(await faceRow.count()).toBeGreaterThanOrEqual(1);

      // Must start NOT covered (suggest, never force!)
      expect(await faceRow.first().getAttribute('aria-pressed')).toBe('false');
      expect(await faceRow.first().textContent()).toContain('Suggested');
      expect(await page.textContent('.cover-status-row')).toContain('No covers added yet');

      // User taps Face row -> flips to Covered
      await faceRow.first().click();
      expect(await faceRow.first().getAttribute('aria-pressed')).toBe('true');
      expect(await faceRow.first().textContent()).toContain('Covered');
      expect(await page.textContent('.cover-status-row')).toContain('1 area covered');

      // Export clean JPEG and verify solid black pixels burned into the face area
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));
      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);

      const decoded = await decodeStoredImage(helperPage, outBytes);
      // Center of a front-facing headshot should be covered solid black RGB(0,0,0)
      let blackCount = 0;
      let totalSamples = 0;
      for (let fy = 0.30; fy <= 0.60; fy += 0.05) {
        for (let fx = 0.40; fx <= 0.60; fx += 0.05) {
          const [r, g, b] = samplePixel(decoded, fx * decoded.width, fy * decoded.height);
          totalSamples += 1;
          if (r === 0 && g === 0 && b === 0) blackCount += 1;
        }
      }
      expect(blackCount).toBe(totalSamples);

      // Privacy & CSP assertions
      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          idbCount = (await indexedDB.databases()).length;
        }
        return {
          local: localStorage.length,
          session: sessionStorage.length,
          idbCount,
        };
      });
      expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    } finally {
      await context.close();
    }
  }, 40_000);

  it('finds 0 faces on a plain non-face body image and shows honest copy', async () => {
    const darkBody = await generateDarkBodyJpeg(helperPage);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="body"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'non-face-body.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(darkBody),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);
      await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
        state: 'visible',
        timeout: 25_000,
      });

      expect(await page.locator('.suggestion-item[data-source="face"]').count()).toBe(0);
      const text = ((await page.textContent('main')) ?? '').toLowerCase();
      expect(text).toContain('please check the photo yourself');
      expect(text).not.toContain('nothing found');
      expect(text).not.toMatch(/\bsafe\b/);
    } finally {
      await context.close();
    }
  }, 35_000);

  it('completes the full 6-screen Filipino flow with OCR, live language toggle, and clean export', async () => {
    const labBytes = await generateSyntheticPhLabReportPng(helperPage);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Screen 1: Step 1 of 6, choose Filipino
      expect(await page.textContent('.step-label')).toBe('Step 1 of 6');
      await page.locator('button[data-lang="fil"]').click();
      expect(await page.evaluate(() => document.documentElement.lang)).toBe('fil');

      // Screen 2: Hakbang 2 ng 6
      expect(await page.textContent('.step-label')).toBe('Hakbang 2 ng 6');
      expect(await page.textContent('body')).toContain('Litrato ng katawan');
      expect(await page.textContent('body')).toContain('Dokumento');
      await page.locator('button[data-mode="document"]').click();

      // Screen 3: Capture in Filipino
      expect(await page.textContent('.step-label')).toBe('Hakbang 3 ng 6');
      await page.locator('#gallery-input').setInputFiles({
        name: 'lab-fil.png',
        mimeType: 'image/png',
        buffer: Buffer.from(labBytes),
      });

      // Screen 4: Clarity in Filipino
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.textContent('main')).toContain('Mababasa ba ito ng doktor?');
      expect(await page.textContent('main')).toContain('Mukhang malinaw ang litrato');
      await page.getByRole('button', { name: /ituloy sa pagtakip ng detalye/i }).click();

      // Screen 5: Cover in Filipino + wait for OCR
      await waitForCoverCanvasReady(page);
      await page.locator('.ocr-inline-btn', { hasText: /suriin ulit/i }).waitFor({
        state: 'visible',
        timeout: 35_000,
      });

      const items = page.locator('.suggestion-item');
      const labelsFil = (await items.allTextContents()).join(' | ');
      expect(labelsFil).toContain('Pangalan');
      expect(labelsFil).toContain('Numero ng telepono');
      expect(labelsFil).toContain('Numero ng ID');
      expect(labelsFil).toContain('Email');
      expect(labelsFil).toContain('Tirahan');
      expect(labelsFil).toContain('Petsa ng kapanganakan');
      expect(labelsFil).toContain('Nakatakip');

      // Toggle first item to Kept ("Ipinapakita")
      await items.first().click();
      expect(await items.first().textContent()).toContain('Ipinapakita');

      // Quick topbar switch FIL -> EN preserves all 6 boxes & photo!
      await page.locator('button.lang-switch-btn').click();
      expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
      expect(await page.locator('.suggestion-item').count()).toBe(6);
      expect(await page.locator('.suggestion-item').first().textContent()).toContain('Kept');

      // Switch back EN -> FIL
      await page.locator('button.lang-switch-btn').click();
      expect(await page.evaluate(() => document.documentElement.lang)).toBe('fil');
      expect(await page.locator('.suggestion-item').count()).toBe(6);

      // Re-cover first item and export on Screen 6
      await page.locator('.suggestion-item').first().click();
      await page.getByRole('button', { name: /silipin ang malinis na litrato/i }).click();

      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.textContent('.step-label')).toBe('Hakbang 6 ng 6');
      const previewText = ((await page.textContent('body')) ?? '').toLowerCase();
      expect(previewText).toContain('pakisuri po mismo ang litrato bago ipadala.');
      expect(previewText).not.toContain('ligtas');
      expect(previewText).not.toContain('walang nakita');
      expect(previewText).not.toMatch(/\bsafe\b/);

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /i-save sa cellphone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));
      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);
    } finally {
      await context.close();
    }
  }, 45_000);

  it('keeps zero horizontal overflow and >=52px primary touch targets at 360x640 in EN and FIL', async () => {
    const docBytes = await generateSyntheticDocumentJpeg(helperPage, 0);
    const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
    const page = await context.newPage();

    const checkViewport = async (label: string, checkPrimaryBtn = true) => {
      const result = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        const primaryBtns = Array.from(document.querySelectorAll('.btn-primary')).map((el) => ({
          text: (el.textContent ?? '').trim(),
          height: el.getBoundingClientRect().height,
        }));
        const topbarOverflow = (() => {
          const bar = document.querySelector('.topbar');
          if (!bar) return 0;
          return bar.scrollWidth - bar.clientWidth;
        })();
        return { overflow, topbarOverflow, primaryBtns };
      });
      expect(result.overflow, `${label} horizontal overflow`).toBeLessThanOrEqual(0);
      expect(result.topbarOverflow, `${label} topbar overflow`).toBeLessThanOrEqual(0);
      if (checkPrimaryBtn) {
        for (const btn of result.primaryBtns) {
          expect(btn.height, `${label} primary btn "${btn.text}" height`).toBeGreaterThanOrEqual(52);
        }
      }
    };

    try {
      for (const lang of ['en', 'fil'] as const) {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await checkViewport(`${lang}/screen1-language`, false);

        await page.locator(`button[data-lang="${lang}"]`).click();
        await page.locator('.mode-card').first().waitFor({ state: 'visible' });
        await checkViewport(`${lang}/screen2-mode`, false);

        await page.locator('button[data-mode="document"]').click();
        await page.locator('#gallery-input').waitFor({ state: 'attached' });
        await checkViewport(`${lang}/screen3-capture`, true);

        await page.locator('#gallery-input').setInputFiles({
          name: `small-${lang}.jpg`,
          mimeType: 'image/jpeg',
          buffer: Buffer.from(docBytes),
        });
        await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
        await checkViewport(`${lang}/screen4-clarity`, true);

        const proceed = page.locator('footer.bottom-bar .btn-primary');
        await proceed.click();
        await waitForCoverCanvasReady(page);
        const skipBtn = page.locator('.ocr-inline-btn', { hasText: /skip|laktawan/i });
        if (await skipBtn.isVisible().catch(() => false)) {
          await page.locator('.ocr-panel').evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await skipBtn.click();
        }
        await checkViewport(`${lang}/screen5-cover`, true);

        await page.locator('footer.bottom-bar .btn-primary').click();
        await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
        await checkViewport(`${lang}/screen6-preview`, true);
      }
    } finally {
      await context.close();
    }
  }, 45_000);

  it('reloads cleanly offline once the service worker caches the app shell', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      // Wait for SW registration, activation, and active controller
      const swReady = await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return false;
        const reg = await navigator.serviceWorker.ready;
        if (navigator.serviceWorker.controller) return true;
        return new Promise<boolean>((resolve) => {
          const timer = window.setTimeout(() => resolve(Boolean(reg.active)), 5000);
          navigator.serviceWorker.addEventListener(
            'controllerchange',
            () => {
              window.clearTimeout(timer);
              resolve(true);
            },
            { once: true },
          );
        });
      });
      expect(swReady).toBe(true);

      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('button[data-lang="en"]').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.textContent('.ver-btn')).toBe('ver. 1.3.1');
      expect(pageErrors).toEqual([]);
    } finally {
      await context.setOffline(false);
      await context.close();
    }
  }, 30_000);

  it('runs sequential OCR + embedded ID photo face detection on a document with zero leaks', async () => {
    const portraitPath = path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-portrait.jpg');
    const portraitBytes = new Uint8Array(await readFile(portraitPath));
    const portraitB64 = Buffer.from(portraitBytes).toString('base64');

    const docWithIdB64 = await helperPage.evaluate(async (inputB64) => {
      const bin = atob(inputB64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([arr], { type: 'image/jpeg' }));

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

      const photoSize = 260;
      const cropSide = Math.min(bmp.width, bmp.height);
      const sx = (bmp.width - cropSide) / 2;
      const sy = Math.max(0, (bmp.height - cropSide) * 0.25);
      ctx.drawImage(bmp, sx, sy, cropSide, cropSide, 870, 140, photoSize, photoSize);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 3;
      ctx.strokeRect(870, 140, photoSize, photoSize);
      bmp.close();

      ctx.fillStyle = '#000000';
      ctx.font = '32px sans-serif';
      ctx.fillText('Patient Name: MATEO CRUZ', 60, 200);
      ctx.fillText('Birth Date: 03/21/1993', 60, 290);
      ctx.fillText('Mobile: 0917-444-8899', 60, 380);
      ctx.fillText('PhilHealth: 18-334455667-8', 60, 470);
      ctx.fillText('Hemoglobin: 14.0 g/dL', 60, 680);
      return c.toDataURL('image/jpeg', 0.90).split(',')[1] ?? '';
    }, portraitB64);

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== BASE_URL) externalRequests.push(url);
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="document"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'doc-with-id-photo.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(docWithIdB64, 'base64'),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('.ocr-inline-btn');
          const spinner = document.querySelector('.ocr-panel .spinner');
          return Boolean(btn && /scan again/i.test(btn.textContent ?? '') && !spinner);
        },
        undefined,
        { timeout: 45_000 },
      );

      const ocrCount = await page.locator('.suggestion-item[data-source="ocr"]').count();
      const faceItems = page.locator('.suggestion-item[data-source="face"]');
      expect(ocrCount).toBe(4);
      expect(await faceItems.count()).toBeGreaterThanOrEqual(1);
      // Suggest face, never force covering
      expect(await faceItems.first().getAttribute('aria-pressed')).toBe('false');

      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          idbCount = (await indexedDB.databases()).length;
        }
        return { local: localStorage.length, session: sessionStorage.length, idbCount };
      });
      expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    } finally {
      await context.close();
    }
  }, 55_000);

  it('detects all 3 faces in a synthetic varying-depth group photo, updates face-covered headline, and burns solid black', async () => {
    const portraitPath = path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-portrait.jpg');
    const portraitB64 = (await readFile(portraitPath)).toString('base64');

    const groupB64 = await helperPage.evaluate(async (inputB64) => {
      const bin = atob(inputB64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([arr], { type: 'image/jpeg' }));

      const c = document.createElement('canvas');
      c.width = 1280;
      c.height = 960;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#E8E4DC';
      ctx.fillRect(0, 0, c.width, c.height);
      // 3 people at varying depth: foreground left, midground center, background right tilted -18 deg
      ctx.drawImage(bmp, 80, 320, 340, 340);
      ctx.drawImage(bmp, 490, 300, 195, 195);
      ctx.save();
      ctx.translate(770, 370);
      ctx.rotate((-18 * Math.PI) / 180);
      ctx.drawImage(bmp, -72, -72, 145, 145);
      ctx.restore();
      bmp.close();
      return c.toDataURL('image/jpeg', 0.88).split(',')[1] ?? '';
    }, portraitB64);

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== BASE_URL) externalRequests.push(url);
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="body"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'synthetic-group-3.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(groupB64, 'base64'),
      });

      await advancePastClarity(page);
      await waitForCoverCanvasReady(page);
      await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
        state: 'visible',
        timeout: 25_000,
      });

      const faceItems = page.locator('.suggestion-item[data-source="face"]');
      expect(await faceItems.count()).toBe(3);

      // Left-to-right labels, all suggested (not forced)
      expect(await faceItems.nth(0).textContent()).toContain('Face 1');
      expect(await faceItems.nth(1).textContent()).toContain('Face 2');
      expect(await faceItems.nth(2).textContent()).toContain('Face 3');
      for (let i = 0; i < 3; i += 1) {
        expect(await faceItems.nth(i).getAttribute('aria-pressed')).toBe('false');
      }
      expect(await page.textContent('.ocr-panel-status')).toContain('3 faces suggested (not covered yet)');

      // Tap Face 1 -> "1 of 3 faces covered"
      await faceItems.nth(0).click();
      expect(await page.textContent('.ocr-panel-status')).toContain('1 of 3 faces covered');

      // Tap Face 2 & Face 3 -> "3 faces covered"
      await faceItems.nth(1).click();
      await faceItems.nth(2).click();
      expect(await page.textContent('.ocr-panel-status')).toContain('3 faces covered');

      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));
      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);

      const decoded = await decodeStoredImage(helperPage, outBytes);
      // Verify all 3 face centers are pure solid black RGB(0,0,0)
      for (const [nx, ny] of [[0.195, 0.49], [0.46, 0.405], [0.60, 0.37]]) {
        const [r, g, b] = samplePixel(decoded, nx! * decoded.width, ny! * decoded.height);
        expectRgbClose([r, g, b], [0, 0, 0], 0);
      }

      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          idbCount = (await indexedDB.databases()).length;
        }
        return { local: localStorage.length, session: sessionStorage.length, idbCount };
      });
      expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    } finally {
      await context.close();
    }
  }, 45_000);

  it('supports Settings, Advanced Settings, Light/Dark mode, Compact export, and zero storage', async () => {
    const oversized = await generateQuadrantJpeg(helperPage, 4000, 3000, 1);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const externalRequests: string[] = [];
    const consoleErrors: string[] = [];
    const cspViolations: string[] = [];

    await page.addInitScript(() => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
          `${ev.violatedDirective}:${ev.blockedURI}`,
        );
      });
    });

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== BASE_URL) externalRequests.push(url);
      }
    });

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
        consoleErrors.push(text);
      }
    });

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Open Settings modal from topbar
      await page.locator('.settings-btn').click();
      const dialog = page.locator('dialog.settings-dialog');
      await dialog.waitFor({ state: 'visible' });

      // Switch to Dark mode and verify data-theme, theme-color, and computed body background
      await dialog.locator('button[data-setting="theme"][data-value="dark"]').click();
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#0F1419');
      const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(darkBg).toBe('rgb(15, 20, 25)');

      // Expand Advanced settings (closed by default)
      const adv = dialog.locator('details.advanced-settings');
      expect(await adv.getAttribute('open')).toBeNull();
      await adv.locator('summary').click();
      expect(await adv.getAttribute('open')).not.toBeNull();

      // Enable Compact export size (960px body maxEdge) + Always show clarity details
      await dialog.locator('button[data-setting="exportSize"][data-value="compact"]').click();
      await dialog.locator('button[data-setting="alwaysShowClarityDetails"]').click();
      expect(
        await dialog.locator('button[data-setting="alwaysShowClarityDetails"]').getAttribute('aria-checked'),
      ).toBe('true');

      // Close Settings and verify photo flow honors Compact + auto-open clarity details
      await dialog.getByRole('button', { name: /^close$/i }).click();
      await dialog.waitFor({ state: 'hidden' });

      await page.locator('button[data-lang="en"]').click();
      await page.locator('button[data-mode="body"]').click();
      await page.locator('#gallery-input').setInputFiles({
        name: 'oversized-compact.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(oversized),
      });

      await page.locator('.clarity-banner').waitFor({ state: 'visible', timeout: 10_000 });
      // Auto-opened clarity details!
      expect(await page.locator('details.clarity-details').getAttribute('open')).not.toBeNull();

      // Proceed, skip face scan, preview & download to verify 960x720 compact export
      await page.locator('footer.bottom-bar .btn-primary').click();
      await waitForCoverCanvasReady(page);
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      const dlPath = await download.path();
      if (!dlPath) throw new Error('Download path missing');
      const outBytes = new Uint8Array(await readFile(dlPath));
      expect(isCleanJpegExport(inspectJpegMetadata(outBytes))).toBe(true);
      const decoded = await decodeStoredImage(helperPage, outBytes);
      expect(decoded.width).toBe(960);
      expect(decoded.height).toBe(720);

      // Re-open Settings, test Reset to defaults -> Light/System theme restored
      await page.locator('.settings-btn').click();
      await dialog.waitFor({ state: 'visible' });
      await dialog.locator('button[data-action="reset-settings"]').click();
      expect(
        await dialog.locator('button[data-setting="theme"][data-value="system"]').getAttribute('aria-pressed'),
      ).toBe('true');
      expect(
        await dialog.locator('button[data-setting="exportSize"][data-value="standard"]').getAttribute('aria-pressed'),
      ).toBe('true');
      await dialog.getByRole('button', { name: /^close$/i }).click();

      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      const violations = await page.evaluate(
        () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
      );
      cspViolations.push(...violations);
      expect(cspViolations).toEqual([]);

      const storageCounts = await page.evaluate(async () => {
        let idbCount = 0;
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
          idbCount = (await indexedDB.databases()).length;
        }
        return { local: localStorage.length, session: sessionStorage.length, idbCount };
      });
      expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
    } finally {
      await context.close();
    }
  }, 45_000);

  it('detects all 3 faces in a photorealistic generated group room photo and 0 faces on forearm skin photo', async () => {
    const groupBytes = await readFile(path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-group-room.jpg'));
    const forearmBytes = await readFile(path.join(PROJECT_ROOT, 'tests', 'fixtures', 'synthetic-skin-forearm.jpg'));

    const runBodyCheck = async (name: string, bytes: Buffer, expectFaces: number) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      const page = await context.newPage();
      const externalRequests: string[] = [];
      const consoleErrors: string[] = [];
      const cspViolations: string[] = [];

      await page.addInitScript(() => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (ev) => {
          (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
            `${ev.violatedDirective}:${ev.blockedURI}`,
          );
        });
      });

      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith('http://') || url.startsWith('https://')) {
          if (new URL(url).origin !== BASE_URL) externalRequests.push(url);
        }
      });

      page.on('console', (msg) => {
        const text = msg.text();
        if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
          consoleErrors.push(text);
        }
      });

      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator('button[data-mode="body"]').click();
        await page.locator('#gallery-input').setInputFiles({
          name,
          mimeType: 'image/jpeg',
          buffer: bytes,
        });
        await advancePastClarity(page);
        await waitForCoverCanvasReady(page);
        await page.locator('.ocr-inline-btn', { hasText: /scan for text/i }).waitFor({
          state: 'visible',
          timeout: 25_000,
        });

        const faceItems = page.locator('.suggestion-item[data-source="face"]');
        expect(await faceItems.count()).toBe(expectFaces);
        for (let i = 0; i < expectFaces; i += 1) {
          expect(await faceItems.nth(i).getAttribute('aria-pressed')).toBe('false');
        }

        expect(externalRequests).toEqual([]);
        expect(consoleErrors).toEqual([]);
        const violations = await page.evaluate(
          () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
        );
        cspViolations.push(...violations);
        expect(cspViolations).toEqual([]);
      } finally {
        await context.close();
      }
    };

    await runBodyCheck('synthetic-group-room.jpg', groupBytes, 3);
    await runBodyCheck('synthetic-skin-forearm.jpg', forearmBytes, 0);
  }, 55_000);

  it('handles messy skewed 7-deg lab photo (deskew OCR) and dim cluttered 3-person room photo with strictly same-origin prefetch', async () => {
    const skewedLabBytes = await readFile(
      path.join(PROJECT_ROOT, 'tests', 'fixtures', 'messy-skewed-lab-7deg.jpg'),
    );
    const dimGroupBytes = await readFile(
      path.join(PROJECT_ROOT, 'tests', 'fixtures', 'messy-dim-group-clutter.jpg'),
    );

    const runCheck = async (
      name: string,
      mode: 'document' | 'body',
      bytes: Buffer,
      expectFaces: number,
      expectOcrMin: number,
    ) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const externalRequests: string[] = [];
      const consoleErrors: string[] = [];
      const cspViolations: string[] = [];

      await page.addInitScript(() => {
        (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (ev) => {
          (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
            `${ev.violatedDirective}:${ev.blockedURI}`,
          );
        });
      });

      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith('http://') || url.startsWith('https://')) {
          if (new URL(url).origin !== BASE_URL) externalRequests.push(url);
        }
      });

      page.on('console', (msg) => {
        const text = msg.text();
        if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
          consoleErrors.push(text);
        }
      });

      try {
        await page.goto(BASE_URL, { waitUntil: 'networkidle' });
        await page.locator('button[data-lang="en"]').click();
        await page.locator(`button[data-mode="${mode}"]`).click();
        await page.locator('#gallery-input').setInputFiles({
          name,
          mimeType: 'image/jpeg',
          buffer: bytes,
        });
        await advancePastClarity(page);
        await waitForCoverCanvasReady(page);

        if (mode === 'document') {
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

        const faceItems = page.locator('.suggestion-item[data-source="face"]');
        const ocrItems = page.locator('.suggestion-item[data-source="ocr"]');
        expect(await faceItems.count()).toBe(expectFaces);
        expect(await ocrItems.count()).toBeGreaterThanOrEqual(expectOcrMin);
        for (let i = 0; i < expectFaces; i += 1) {
          expect(await faceItems.nth(i).getAttribute('aria-pressed')).toBe('false');
        }

        expect(externalRequests).toEqual([]);
        expect(consoleErrors).toEqual([]);
        const violations = await page.evaluate(
          () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
        );
        cspViolations.push(...violations);
        expect(cspViolations).toEqual([]);

        const storageCounts = await page.evaluate(async () => {
          let idbCount = 0;
          if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
            idbCount = (await indexedDB.databases()).length;
          }
          return { local: localStorage.length, session: sessionStorage.length, idbCount };
        });
        expect(storageCounts).toEqual({ local: 0, session: 0, idbCount: 0 });
      } finally {
        await context.close();
      }
    };

    await runCheck('messy-skewed-lab-7deg.jpg', 'document', skewedLabBytes, 0, 4);
    await runCheck('messy-dim-group-clutter.jpg', 'body', dimGroupBytes, 3, 0);
  }, 60_000);
});
