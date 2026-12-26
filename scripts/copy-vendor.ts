import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const BLAZE_FACE_EXPECTED_SHA256 =
  'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_VENDOR = path.join(PROJECT_ROOT, 'public', 'vendor');
const TESS_VENDOR_DIR = path.join(PUBLIC_VENDOR, 'tesseract');
const MP_VENDOR_DIR = path.join(PUBLIC_VENDOR, 'mediapipe');
const MP_WASM_VENDOR_DIR = path.join(MP_VENDOR_DIR, 'wasm');

const TESS_WORKER_SRC = path.join(
  PROJECT_ROOT,
  'node_modules',
  'tesseract.js',
  'dist',
  'worker.min.js',
);

const TESS_CORE_DIR = path.join(PROJECT_ROOT, 'node_modules', 'tesseract.js-core');
const TESS_CORE_FILES = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];

const TESS_LANG_SRC_CANDIDATES = [
  path.join(
    PROJECT_ROOT,
    'node_modules',
    '@tesseract.js-data',
    'eng',
    '4.0.0_best_int',
    'eng.traineddata.gz',
  ),
  path.join(
    PROJECT_ROOT,
    'node_modules',
    '@tesseract.js-data',
    'eng',
    '4.0.0',
    'eng.traineddata.gz',
  ),
];

const MP_WASM_SRC_DIR = path.join(
  PROJECT_ROOT,
  'node_modules',
  '@mediapipe',
  'tasks-vision',
  'wasm',
);
const MP_MODEL_SRC = path.join(
  PROJECT_ROOT,
  'vendor-models',
  'blaze_face_short_range.tflite',
);

async function findExistingFile(candidates: readonly string[]): Promise<string> {
  for (const candidate of candidates) {
    try {
      await stat(candidate);
      return candidate;
    } catch {
      // Try next candidate.
    }
  }
  throw new Error(`Could not find any of: ${candidates.join(', ')}`);
}

async function copyFileList(
  label: string,
  items: ReadonlyArray<{ src: string; dest: string }>,
): Promise<number> {
  let totalBytes = 0;
  for (const item of items) {
    await copyFile(item.src, item.dest);
    const info = await stat(item.dest);
    totalBytes += info.size;
    console.log(
      `[${label}] Copied ${path.basename(item.dest)} (${(info.size / (1024 * 1024)).toFixed(2)} MB)`,
    );
  }
  return totalBytes;
}

async function copyVendorAssets(): Promise<void> {
  await rm(PUBLIC_VENDOR, { recursive: true, force: true });
  await mkdir(TESS_VENDOR_DIR, { recursive: true });
  await mkdir(MP_WASM_VENDOR_DIR, { recursive: true });

  const langSrc = await findExistingFile(TESS_LANG_SRC_CANDIDATES);
  const tessBytes = await copyFileList('tesseract', [
    { src: TESS_WORKER_SRC, dest: path.join(TESS_VENDOR_DIR, 'worker.min.js') },
    ...TESS_CORE_FILES.map((name) => ({
      src: path.join(TESS_CORE_DIR, name),
      dest: path.join(TESS_VENDOR_DIR, name),
    })),
    { src: langSrc, dest: path.join(TESS_VENDOR_DIR, 'eng.traineddata.gz') },
  ]);

  const mpFiles = (await readdir(MP_WASM_SRC_DIR))
    .filter((f) => f.startsWith('vision_wasm_') && (f.endsWith('.js') || f.endsWith('.wasm')))
    .sort();

  if (mpFiles.length === 0) {
    throw new Error(`No vision_wasm_* files found in ${MP_WASM_SRC_DIR}`);
  }

  const modelBytes = await readFile(MP_MODEL_SRC);
  const actualSha256 = createHash('sha256').update(modelBytes).digest('hex');
  if (actualSha256 !== BLAZE_FACE_EXPECTED_SHA256) {
    throw new Error(
      `Model integrity check failed for blaze_face_short_range.tflite: expected ${BLAZE_FACE_EXPECTED_SHA256}, got ${actualSha256}`,
    );
  }

  const mpBytes = await copyFileList('mediapipe', [
    ...mpFiles.map((name) => ({
      src: path.join(MP_WASM_SRC_DIR, name),
      dest: path.join(MP_WASM_VENDOR_DIR, name),
    })),
    {
      src: MP_MODEL_SRC,
      dest: path.join(MP_VENDOR_DIR, 'blaze_face_short_range.tflite'),
    },
  ]);

  console.log(
    `Self-hosted assets ready: tesseract=${(tessBytes / (1024 * 1024)).toFixed(2)} MB, mediapipe=${(mpBytes / (1024 * 1024)).toFixed(2)} MB`,
  );
}

void copyVendorAssets();
