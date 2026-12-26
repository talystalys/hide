import { spawn, type ChildProcess } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inspectJpegMetadata, isCleanJpegExport } from '../src/core/exif';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;

interface TrackedPage {
  context: BrowserContext;
  page: Page;
  externalRequests: string[];
  consoleErrors: string[];
  pageErrors: string[];
  getCspViolations: () => Promise<string[]>;
  getStorageCounts: () => Promise<{ local: number; session: number; idbCount: number }>;
  assertClean: () => Promise<void>;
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

async function createTrackedPage(
  browser: Browser,
  viewport = { width: 390, height: 844 },
): Promise<TrackedPage> {
  const context = await browser.newContext({
    viewport,
    acceptDownloads: true,
  });
  const page = await context.newPage();

  const externalRequests: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  await page.addInitScript(() => {
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (ev) => {
      (window as unknown as { __cspViolations: string[] }).__cspViolations.push(
        `${ev.violatedDirective}:${ev.blockedURI}`,
      );
    });
  });

  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (
      url.startsWith(BASE_URL) ||
      url.startsWith('blob:') ||
      url.startsWith('data:')
    ) {
      return route.continue();
    }
    externalRequests.push(url);
    return route.abort();
  });

  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && !text.startsWith('INFO: Created TensorFlow Lite')) {
      consoleErrors.push(text);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  const getCspViolations = async (): Promise<string[]> =>
    page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);

  const getStorageCounts = async () =>
    page.evaluate(async () => {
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

  const assertClean = async () => {
    expect(externalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(await getCspViolations()).toEqual([]);
    expect(await getStorageCounts()).toEqual({ local: 0, session: 0, idbCount: 0 });
  };

  return {
    context,
    page,
    externalRequests,
    consoleErrors,
    pageErrors,
    getCspViolations,
    getStorageCounts,
    assertClean,
  };
}

async function generateValidDocJpeg(page: Page): Promise<Uint8Array> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 640;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 960, 640);
    ctx.fillStyle = '#0F5C5C';
    ctx.fillRect(0, 0, 960, 80);
    ctx.fillStyle = '#111111';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('CLINICAL SUMMARY', 60, 170);
    ctx.font = '28px sans-serif';
    ctx.fillText('Hemoglobin: 13.8 g/dL', 60, 260);
    ctx.fillText('WBC: 6.4 K/uL', 60, 320);
    ctx.fillText('Report Date: 2026-12-26', 60, 380);
    return c.toDataURL('image/jpeg', 0.94);
  });
  return new Uint8Array(Buffer.from(dataUrl.split(',')[1] ?? '', 'base64'));
}

async function waitForScansToSettle(page: Page, timeoutMs = 30_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('.ocr-panel');
      if (!panel) return true;
      const mode = panel.getAttribute('data-panel-mode');
      return mode !== 'ocr-running' && mode !== 'face-running';
    },
    undefined,
    { timeout: timeoutMs },
  );
  // Allow one brief tick for sequential OCR -> Face transition if document mode just finished OCR.
  await page.waitForTimeout(250);
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('.ocr-panel');
      if (!panel) return true;
      const mode = panel.getAttribute('data-panel-mode');
      return mode !== 'ocr-running' && mode !== 'face-running';
    },
    undefined,
    { timeout: timeoutMs },
  );
}

async function measureSampledRgb(
  page: Page,
  jpegBytes: Uint8Array,
  normX: number,
  normY: number,
): Promise<[number, number, number]> {
  const b64 = Buffer.from(jpegBytes).toString('base64');
  return page.evaluate(
    async ({ base64, nx, ny }) => {
      const bin = atob(base64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: 'image/jpeg' });
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const x = Math.min(c.width - 1, Math.max(0, Math.round(nx * c.width)));
      const y = Math.min(c.height - 1, Math.max(0, Math.round(ny * c.height)));
      const p = ctx.getImageData(x, y, 1, 1).data;
      return [p[0], p[1], p[2]] as [number, number, number];
    },
    { base64: b64, nx: normX, ny: normY },
  );
}

describe('Hackathon stress, chaos, 1-tap sample photo & deployment readiness (ver. 1.3.1)', () => {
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

  it('1-tap sample photo works end-to-end for both Document (5 PII) and Body (3 unforced faces)', async () => {
    const tp = await createTrackedPage(browser);
    try {
      const { page } = tp;
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Language -> Document -> verify subtle sample cues -> 1-tap sample lab result
      await page.locator('[data-lang="en"]').click();
      expect(await page.locator('.mode-sample-hint').isVisible()).toBe(true);
      await page.locator('[data-mode="document"]').click();
      expect(await page.locator('.sample-card').isVisible()).toBe(true);
      await page.locator('[data-action="try-sample"]').click();

      // Clarity passes
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      expect(await page.textContent('.clarity-banner-ok')).toContain(
        'Photo looks clear enough to check',
      );
      await page.getByRole('button', { name: /continue to cover details/i }).click();

      // Cover: wait for OCR + Face
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await waitForScansToSettle(page, 35_000);

      const docSuggestionCount = await page.locator('.suggestion-item').count();
      expect(docSuggestionCount).toBeGreaterThanOrEqual(5);

      const docStatusText = (await page.textContent('.cover-status-row')) ?? '';
      expect(docStatusText).toMatch(/[5-9]\s+areas?\s+covered|\d{2,}\s+areas?\s+covered/);

      // Preview & download clean JPEG (confirm screen transition resets scroll to top)
      await page.evaluate(() => window.scrollTo(0, 300));
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const [docDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      expect(docDownload.suggestedFilename()).toBe('hide-document-clean.jpg');
      const docPath = await docDownload.path();
      if (!docPath) throw new Error('Doc download path missing');
      const docBytes = new Uint8Array(await readFile(docPath));
      const docMeta = inspectJpegMetadata(docBytes);
      expect(isCleanJpegExport(docMeta)).toBe(true);

      // Check another photo -> Body -> 1-tap sample group photo
      await page.getByRole('button', { name: /check another photo/i }).click();
      await page.locator('[data-mode="body"]').click();
      await page.locator('[data-action="try-sample"]').click();

      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByRole('button', { name: /continue to cover details/i }).click();

      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await waitForScansToSettle(page, 30_000);

      // All 3 faces suggested, NOT forced
      expect(await page.textContent('.ocr-panel')).toContain(
        '3 faces suggested (not covered yet)',
      );
      const faceChips = page.locator('.suggestion-item');
      expect(await faceChips.count()).toBe(3);

      for (let i = 0; i < 3; i++) {
        await faceChips.nth(i).click();
      }
      const headerText = (await page.textContent('.ocr-panel')) ?? '';
      expect(headerText).toContain('3 faces covered');

      // Record one face box center by reading the canvas state via preview download solid-black check
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      const previewMeta = (await page.textContent('.meta-card')) ?? '';
      expect(previewMeta).toContain('3 areas covered solid black');

      const [bodyDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /save to phone/i }).click(),
      ]);
      expect(bodyDownload.suggestedFilename()).toBe('hide-photo-clean.jpg');
      const bodyPath = await bodyDownload.path();
      if (!bodyPath) throw new Error('Body download path missing');
      const bodyBytes = new Uint8Array(await readFile(bodyPath));
      expect(isCleanJpegExport(inspectJpegMetadata(bodyBytes))).toBe(true);

      // Confirm at least a substantial region of the body photo is now solid black (RGB <= 12)
      let blackSamples = 0;
      for (let gy = 1; gy <= 9; gy++) {
        for (let gx = 1; gx <= 9; gx++) {
          const [r, g, b] = await measureSampledRgb(helperPage, bodyBytes, gx / 10, gy / 10);
          if (r <= 12 && g <= 12 && b <= 12) blackSamples++;
        }
      }
      expect(blackSamples).toBeGreaterThanOrEqual(2);

      await tp.assertClean();
    } finally {
      await tp.context.close();
    }
  }, 90_000);

  it('isolates consecutive multi-photo sessions with zero stale cover boxes', async () => {
    const tp = await createTrackedPage(browser);
    try {
      const { page } = tp;
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      // Photo #1: Document sample with OCR covers
      await page.locator('[data-lang="en"]').click();
      await page.locator('[data-mode="document"]').click();
      await page.locator('[data-action="try-sample"]').click();
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await waitForScansToSettle(page, 35_000);
      expect(await page.locator('.suggestion-item').count()).toBeGreaterThanOrEqual(5);

      // Navigate Preview -> Check another photo
      await page.getByRole('button', { name: /preview clean photo/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /check another photo/i }).click();

      // Photo #2: Body sample -> Back to Clarity -> Back to Capture -> Back to Mode -> Document
      await page.locator('[data-mode="body"]').click();
      await page.locator('[data-action="try-sample"]').click();
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /back/i }).click();
      await page.locator('.clarity-thumb').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /back/i }).click();
      await page.locator('[data-action="try-sample"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByRole('button', { name: /back/i }).click();
      await page.locator('[data-mode="document"]').click();

      // Photo #3: Clean clinical doc upload -> zero stale boxes from photo #1 or #2
      const cleanDoc = await generateValidDocJpeg(helperPage);
      await page.locator('#gallery-input').setInputFiles({
        name: 'clinical-clean.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(cleanDoc),
      });
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await waitForScansToSettle(page, 35_000);

      expect(await page.locator('.suggestion-item').count()).toBe(0);
      expect(await page.textContent('.cover-status-row')).toContain('No covers added yet');

      await tp.assertClean();
    } finally {
      await tp.context.close();
    }
  }, 90_000);

  it('rejects 0-byte, corrupt, plain-text, and SVG uploads cleanly and recovers on next valid photo', async () => {
    const tp = await createTrackedPage(browser);
    try {
      const { page } = tp;
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('[data-lang="en"]').click();
      await page.locator('[data-mode="document"]').click();

      const badFiles = [
        { name: 'empty.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) },
        {
          name: 'corrupt.jpg',
          mimeType: 'image/jpeg',
          buffer: Buffer.from('not-a-real-jpeg-at-all-1234567890'),
        },
        {
          name: 'notes.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('hello world'),
        },
        {
          name: 'vector.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'),
        },
        {
          name: 'evil.jpg',
          mimeType: 'image/jpeg',
          buffer: Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        },
      ];

      for (const bad of badFiles) {
        await page.locator('#gallery-input').setInputFiles(bad);
        const alert = page.locator('[role="alert"]');
        await alert.waitFor({ state: 'visible', timeout: 5_000 });
        expect((await alert.textContent())?.trim().length).toBeGreaterThan(5);
        // Sample button must NOT stay stuck disabled
        expect(await page.locator('[data-action="try-sample"]').isDisabled()).toBe(false);
        expect(await page.locator('#gallery-input').isDisabled()).toBe(false);
      }

      // Immediately recover with a valid JPEG
      const validDoc = await generateValidDocJpeg(helperPage);
      await page.locator('#gallery-input').setInputFiles({
        name: 'recovered.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(validDoc),
      });
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });

      await tp.assertClean();
    } finally {
      await tp.context.close();
    }
  }, 45_000);

  it('survives mid-scan Back, language/theme switching, rapid toolbar clicks, and keyboard Delete', async () => {
    const tp = await createTrackedPage(browser);
    try {
      const { page } = tp;
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('[data-lang="en"]').click();
      await page.locator('[data-mode="document"]').click();
      await page.locator('[data-action="try-sample"]').click();
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });

      // Enter Cover and immediately Back out mid-scan
      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(80);
      await page.getByRole('button', { name: /back/i }).click();
      await page.locator('.clarity-thumb').waitFor({ state: 'visible', timeout: 10_000 });

      // Re-enter Cover and verify scan completes cleanly
      await page.getByRole('button', { name: /continue to cover details/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });

      // Toggle EN -> FIL -> EN mid-scan
      await page.locator('.lang-switch-btn').click();
      expect(await page.evaluate(() => document.documentElement.lang)).toBe('fil');
      await page.locator('.lang-switch-btn').click();
      expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');

      // Open Settings, switch Dark -> Light -> close mid-scan
      await page.locator('.settings-btn').click();
      await page.locator('.settings-dialog[open]').waitFor({ state: 'visible' });
      await page.locator('[data-setting="theme"][data-value="dark"]').click();
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      await page.locator('[data-setting="theme"][data-value="light"]').click();
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
      await page.locator('.settings-dialog .btn-secondary').click();

      await waitForScansToSettle(page, 35_000);

      // Draw a manual box on canvas, move it with ArrowRight, delete with Delete key
      const canvas = page.locator('.cover-canvas');
      const box = await canvas.boundingBox();
      if (!box) throw new Error('Canvas bounding box missing');
      const beforeCount = await page.locator('.suggestion-item').count();
      const startText = (await page.textContent('.cover-status-row')) ?? '';

      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.3, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(80);
      expect(await page.textContent('.cover-status-row')).not.toBe(startText);

      // Keyboard move + delete selected manual box
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(80);
      expect(await page.locator('.suggestion-item').count()).toBe(beforeCount);

      // Rapid Undo -> Clear all -> Undo
      await page.getByRole('button', { name: /^clear all$/i }).click();
      expect(await page.textContent('.cover-status-row')).toContain('No covers added yet');
      await page.getByRole('button', { name: /^undo$/i }).click();
      await page.getByRole('button', { name: /^undo$/i }).click();
      expect(await page.locator('.suggestion-item').count()).toBeGreaterThanOrEqual(5);

      // Delete first suggested box via Remove cover button and confirm OCR headline updates cleanly
      await page.getByRole('button', { name: /^clear all$/i }).click();
      expect(await page.locator('.suggestion-item').count()).toBe(0);
      await page.getByRole('button', { name: /^undo$/i }).click();
      expect(await page.locator('.suggestion-item').count()).toBeGreaterThanOrEqual(5);

      await tp.assertClean();
    } finally {
      await tp.context.close();
    }
  }, 90_000);

  it('has zero horizontal overflow at 360x640 in Dark Mode + Filipino across all 6 screens and Settings', async () => {
    const tp = await createTrackedPage(browser, { width: 360, height: 640 });
    try {
      const { page } = tp;
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });

      const assertNoOverflow = async (label: string) => {
        const { scrollWidth, innerWidth } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scrollWidth, `overflow on ${label}`).toBeLessThanOrEqual(innerWidth);
      };

      // Screen 1: Language + Dark theme
      await assertNoOverflow('screen-1-light');
      await page.locator('.settings-btn').click();
      await page.locator('.settings-dialog[open]').waitFor({ state: 'visible' });
      await page.locator('[data-setting="theme"][data-value="dark"]').click();
      await page.locator('details.advanced-settings > summary').click();
      await assertNoOverflow('settings-dialog-dark');
      await page.locator('.settings-dialog .btn-secondary').click();

      // Switch to Filipino -> Screen 2: Mode
      await page.locator('[data-lang="fil"]').click();
      await assertNoOverflow('screen-2-mode-fil-dark');

      // Screen 3: Capture (with Try a sample button)
      await page.locator('[data-mode="document"]').click();
      await assertNoOverflow('screen-3-capture-fil-dark');

      // Load sample -> Screen 4: Clarity
      await page.locator('[data-action="try-sample"]').click();
      await page.locator('.clarity-banner-ok').waitFor({ state: 'visible', timeout: 15_000 });
      await assertNoOverflow('screen-4-clarity-fil-dark');

      // Screen 5: Cover
      await page.getByRole('button', { name: /ituloy sa pagtakip ng detalye/i }).click();
      await page.locator('.cover-canvas').waitFor({ state: 'visible', timeout: 10_000 });
      await assertNoOverflow('screen-5-cover-fil-dark');
      await waitForScansToSettle(page, 35_000);
      await assertNoOverflow('screen-5-cover-done-fil-dark');

      // Screen 6: Preview
      await page.getByRole('button', { name: /silipin ang malinis na litrato/i }).click();
      await page.locator('.preview-image').waitFor({ state: 'visible', timeout: 10_000 });
      await assertNoOverflow('screen-6-preview-fil-dark');

      await tp.assertClean();
    } finally {
      await tp.context.close();
    }
  }, 90_000);

  it('ships a complete self-hosted dist/ bundle ready for static HTTPS deployment', async () => {
    const requiredFiles = [
      '_headers',
      'index.html',
      'manifest.webmanifest',
      'sw.js',
      'icons/icon.svg',
      'icons/icon-192.png',
      'icons/icon-512.png',
      'samples/sample-lab.jpg',
      'samples/sample-group.jpg',
      'vendor/mediapipe/blaze_face_short_range.tflite',
      'vendor/tesseract/eng.traineddata.gz',
    ];

    for (const rel of requiredFiles) {
      const full = path.join(DIST_DIR, rel);
      const info = await stat(full);
      expect(info.size, `${rel} should be non-empty`).toBeGreaterThan(0);
    }

    const swText = await readFile(path.join(DIST_DIR, 'sw.js'), 'utf8');
    expect(swText).toContain('hide-shell-v1.3.1');
    expect(swText).toContain('isCacheablePath');
    expect(swText).not.toContain('/*__PRECACHE_ASSETS__*/');
    expect(swText).toMatch(/\.\/assets\/index-[^"']+\.js/);
    expect(swText).toMatch(/\.\/assets\/index-[^"']+\.css/);

    const headersText = await readFile(path.join(DIST_DIR, '_headers'), 'utf8');
    expect(headersText).toContain("Content-Security-Policy: default-src 'self'");
    expect(headersText).toContain("script-src-attr 'none'");
    expect(headersText).toContain("frame-src 'none'");
    expect(headersText).toContain("frame-ancestors 'none'");
    expect(headersText).toContain('Strict-Transport-Security:');
    expect(headersText).toContain('X-Content-Type-Options: nosniff');
    expect(headersText).toContain('X-Frame-Options: DENY');
    expect(headersText).toContain('X-Permitted-Cross-Domain-Policies: none');
    expect(headersText).toContain('Cross-Origin-Opener-Policy: same-origin');
    expect(headersText).toContain('Cross-Origin-Resource-Policy: same-origin');
    expect(headersText).toContain('Referrer-Policy: no-referrer');

    const liveRes = await fetch(BASE_URL);
    expect(liveRes.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(liveRes.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(liveRes.headers.get('x-frame-options')).toBe('DENY');
    expect(liveRes.headers.get('x-permitted-cross-domain-policies')).toBe('none');
    expect(liveRes.headers.get('content-security-policy')).toContain("script-src-attr 'none'");
    expect(liveRes.headers.get('content-security-policy')).toContain("frame-src 'none'");

    const indexHtml = await readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(indexHtml.replace(/&#39;/g, "'")).toContain("default-src 'self'");
    expect(indexHtml).not.toMatch(/https?:\/\//i);

    const tesseractFiles = await readdir(path.join(DIST_DIR, 'vendor/tesseract'));
    expect(tesseractFiles.some((f) => f.includes('worker'))).toBe(true);
    const mpFiles = await readdir(path.join(DIST_DIR, 'vendor/mediapipe'));
    expect(mpFiles.some((f) => f.includes('wasm'))).toBe(true);
  });
});
