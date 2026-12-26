import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const projectRoot = path.resolve(import.meta.dirname, '..');
const iconsDir = path.join(projectRoot, 'public', 'icons');
const svgPath = path.join(iconsDir, 'icon.svg');

async function generateIcons(): Promise<void> {
  const svgContent = await readFile(svgPath, 'utf8');
  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    for (const size of [192, 512]) {
      const context = await browser.newContext({
        viewport: { width: size, height: size },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      await page.setContent(
        `<!doctype html><html><head><style>html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent;}svg{display:block;width:${size}px;height:${size}px;}</style></head><body>${svgContent}</body></html>`,
      );
      const outPath = path.join(iconsDir, `icon-${size}.png`);
      const pngBuffer = await page.screenshot({ type: 'png', omitBackground: true });
      await writeFile(outPath, pngBuffer);
      await context.close();
      console.log(`Wrote ${outPath} (${pngBuffer.length} bytes)`);
    }
  } finally {
    await browser.close();
  }
}

void generateIcons();
