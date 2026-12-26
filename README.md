# Hide

**Check a photo on your phone before sending it to a doctor.**

Hide (`ver. 1.3.1`) is an offline-capable, mobile-first web app built for the **E-Konsulta Christmas Hackathon 2026**. It helps patients answer two practical questions:

1. **Can my doctor read this?** (blur, motion shake, too dark, or glare)
2. **Am I sharing more than I meant to?** (on-device text detection, face detection, solid black pixel covers, and metadata stripping)

> **Important medical notice:** Hide never diagnoses conditions or gives medical advice. If you have urgent symptoms (such as chest pain, trouble breathing, heavy bleeding, or sudden confusion), seek emergency care right away — do not wait to take or send a photo.

---

## Screenshots (fictional sample photos only)

| Step 3 · Capture (Light, 1-tap sample) | Step 5 · Cover (Dark, auto-covered PII) | Step 6 · Preview (Filipino clean export) |
| :---: | :---: | :---: |
| ![Capture screen with Try a sample lab result button](./docs/screenshots/01-capture-sample.png) | ![Dark mode cover screen with solid black boxes on fictional lab result](./docs/screenshots/02-cover-dark.png) | ![Filipino preview screen showing clean exported lab photo](./docs/screenshots/03-preview-fil.png) |

---

## 2-Minute Judge Demo Flow

No personal photo needed — built-in fictional sample photos run completely on-device:

1. Open Hide and tap **English** (or **Filipino**). Note the bilingual urgent-care reminder and `ver. 1.3.1` update log pill.
2. Tap **Document**, then tap **Try a sample lab result** (fictional clinic slip on a desk).
3. Watch **Clarity check** pass, tap **Continue to cover details**, and watch on-device OCR cover all 5 personal fields (`Name`, `Birth date`, `Phone number`, `ID number`, `Address`) solid `#000000` while preserving `Hemoglobin`, `WBC`, and `Report Date`.
4. Toggle **FIL** in the top bar (or switch **Dark** mode in Settings) without losing your photo or covers.
5. Tap **Preview clean photo** to inspect the exact metadata-free JPEG before saving or sharing.
6. Tap **Check another photo** → **Photo of my body** → **Try a sample group photo** to see 3-pass multi-scale face detection suggest all 3 faces **without forcing covers**.
7. Optional: disconnect Wi-Fi / enable Airplane Mode after first load and reload — the Service Worker serves the app shell offline.

---

## 6-Screen Flow (English & Filipino)

Each screen has one clear action, large touch targets (`>= 52 px` primary buttons), plain wording, and an urgent-care reminder:

1. **Language** — Choose **English** or **Filipino**. Includes the visible `ver. 1.3.1` update log pill and a bilingual urgent-care strip. (You can also toggle `FIL` / `EN` or open **Settings** from the top bar on every screen without losing your photo or covers.)
2. **Photo type** — Choose **Photo of my body** or **Document** (lab result, prescription, clinic slip).
3. **Take or choose a photo** — Opens the rear camera or gallery, or loads a built-in fictional sample (**Try a sample lab result** / **Try a sample group photo**) for instant testing. Photos are decoded upright and downscaled in memory (`maxEdge = 1600 px` document, `1280 px` body). Empty files, zero-dimension images, and vector SVGs are rejected cleanly.
4. **Clarity check** — Separately tuned checks for documents vs. body photos. Shows one plain tip to fix blur, darkness, or glare, an optional **Show check details** readout, and always offers **Use anyway**.
5. **Privacy check** —
   - **Document mode:** Runs self-hosted OCR first, then runs multi-scale face detection (catching both large faces and small embedded ID headshots).
   - **Body mode:** Runs self-hosted 3-pass multi-scale face detection automatically (catches close-up, mid-distance, and background faces in group/room photos); text scan remains available on demand.
   - **Tap to cover or keep:** Likely personal text starts covered solid black; faces are always **suggested only (never forced)** so patients can keep them visible if a doctor needs to examine a facial symptom.
   - **Manual covering:** Draw, move, resize (`44×44 px` corner handles), Undo, or remove solid `#000000` boxes anytime — even if scanning is skipped or fails.
6. **Preview & Share / Save** — Displays the exact re-encoded clean JPEG (`hide-document-clean.jpg` or `hide-photo-clean.jpg`) with no EXIF, GPS, XMP, IPTC, or comment metadata. Reminds the user: **"Please check the photo yourself before sending."** / **"Pakisuri po mismo ang litrato bago ipadala."**

---

## Settings, Advanced Settings & Theme (`ver. 1.1.0`)

Tap the gear button in the top bar on any screen to open **Settings**. All settings stay in memory for the current visit only (`localStorage`, `sessionStorage`, and `IndexedDB` remain empty):

- **Appearance (Light / Dark / System):** Follows device preference by default, or switch instantly between high-contrast **Light** and **Dark** themes (updating `<meta name="theme-color">` too).
- **Automatic checks:** Toggle **Auto-scan text on documents** and **Auto-suggest faces** on/off.
- **Advanced settings** (collapsed by default):
  - **Face scan depth:** `Fast` (2 passes, skips fine `3×3` grid), `Balanced` (default 3 passes), or `Thorough` (wider overlap + slightly lower fine-tile threshold).
  - **Face detection sensitivity:** `Standard`, `More recall`, or `Stricter` (fewer false positives).
  - **Clarity check strictness:** `Lenient` (`−8`), `Standard` (`0`), or `Strict` (`+8` sharpness target).
  - **Max export photo size:** `Standard` (`1600 px` doc / `1280 px` body) or `Compact` (`1280 px` doc / `960 px` body for lower memory/bandwidth).
  - **JPEG export quality:** `Standard` (`0.88` doc / `0.85` body) or `High` (`0.94` doc / `0.92` body).
  - **Always show clarity scores:** Auto-expands the diagnostic readout on Step 4.
  - **Reset to defaults** restores all settings to their defaults immediately.

---

## Privacy & Security Architecture

- **Zero backend, zero accounts, zero analytics, zero uploads.** Everything runs locally in the browser using WebAssembly and HTML Canvas.
- **Smart same-origin prefetch (Data Saver–aware):** When you choose **Document** or **Photo of my body** on Step 2, [vendor-prefetch.ts](./src/core/vendor-prefetch.ts) quietly warms only the exact SIMD/non-SIMD WASM and model binaries your device supports so scanning starts faster after you take a photo. Automatically skipped if Data Saver is enabled, and consumes zero retained memory.
- **No persistent storage.** Originals, processed photos, and OCR text are kept only in memory and cleared when you go back or close the tab. `localStorage`, `sessionStorage`, and `IndexedDB` stay empty.
- **No content logging.** App source code contains zero `console.log`/`warn`/`error` calls and never logs image bytes or OCR text.
- **Strict Content Security Policy & HTTP hardening** (both `<meta>` in production builds and HTTP headers in `vite.config.ts` and `public/_headers`):
  ```
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; worker-src 'self' blob:; child-src 'self' blob:; connect-src 'self' blob: data:; img-src 'self' blob: data:; style-src 'self'; font-src 'self'; manifest-src 'self'; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none';
  ```
  Also sets `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`, and an explicit `Permissions-Policy` (`camera=(self)`, all other hardware APIs disabled).
- **Upload, buffer & regex hardening (`ver. 1.3.1`):**
  - Rejects files over `25 MB`, decoded images over `64 MP` / `16,384 px` edge, empty files, vector SVGs, and SVG/XML/HTML polyglots renamed to `.jpg`.
  - Strict JPEG export verification rejects EXIF, GPS, XMP (including Extended XMP), IPTC, `COM`, non-ICC `APP2` (e.g. MPF thumbnails), unexpected `APPn` markers, and trailing bytes after `EOI`, while capping TIFF IFD0 entry parsing (`<= 256`).
  - Actively zeros temporary raw upload/export/grayscale `Uint8Array` buffers immediately after processing, generates cover IDs with `crypto.getRandomValues()`, and sets `lastModified: 0` on shared files.
  - Bounds OCR PII scanning (`<= 500` lines, `<= 512` chars/line) with linear-time email matching to resist ReDoS.
  - Service Worker (`public/sw.js`) caches only HTTP `200` `basic` same-origin responses matching an explicit static path allowlist with no query string.
  - `scripts/copy-vendor.ts` pins and verifies the SHA-256 hash of `vendor-models/blaze_face_short_range.tflite` on every build.
  - **Dependency audit note:** `npm audit --omit=dev` reports **`0` vulnerabilities**. Full `npm audit` flags dev-only advisories in `vitest@3.2.7` (`@vitest/mocker`, `tinypool`, upgrade requires breaking `vitest@5`); none of those packages are bundled into `dist/`.
- **Self-hosted AI & OCR models:**
  - `tesseract.js@7.0.0` LSTM-only worker + `@tesseract.js-data/eng` (`eng.traineddata.gz`, `2.82 MB`; ~`6.65 MB` downloaded per device depending on SIMD support, `14.08 MB` total assets copied to `public/vendor/`).
  - `@mediapipe/tasks-vision@0.10.18` + `blaze_face_short_range.tflite` (`0.22 MB`; ~`9.47 MB` downloaded per device depending on SIMD support, `18.61 MB` total assets copied to `public/vendor/`).
  - *Why `@mediapipe/tasks-vision` is pinned to `0.10.18`:* Newer `1.5.0` attempted silent telemetry POSTs to `odml.pa.googleapis.com` (which our CSP blocked) and shipped larger WASM binaries. `0.10.18` makes zero external requests.
- **Solid pixel burn-in:** Covers are pure `#000000` (alpha 1) filled with outward pixel rounding (`floor`/`ceil`) directly onto the exported canvas — never blur or pixelation. Differential E2E testing confirms `0` pixel difference between two different hidden secrets under the same cover box.
- **Metadata stripping & rotation:** Re-encoding via canvas strips EXIF, GPS, XMP, IPTC, and JPEG `COM` comments (verified by binary JPEG marker scanner in `src/core/exif.ts`). Browser-generated sRGB `APP2` ICC color profiles are allowed so skin tones remain accurate. A runtime orientation probe prevents double rotation on EXIF Orientations `3`, `6`, and `8`.
- **Honest language invariant:** UI copy never says `"safe"`, `"nothing found"`, `"ligtas"`, `"walang nakita"`, or `"walang nahanap"`.

---

## Measured Benchmark Results (`ver. 1.3.1`)

Measured against the built `dist/` bundle in headless Chromium via `npm run benchmark` using **synthetic and fictional fixtures only**.

### Clarity Check (35 images: 29 synthetic + 6 real-photo degraded)

- Method: Crete (2007) 9-tap perceptual re-blur ratio, 2-pass `3×3` Gaussian pre-denoise, Immerkaer (1996) adaptive sensor-noise floor on body photos, red–green (`R − G`) fallback for isoluminant red rashes on brown skin, center-weighted exposure metering (`0.75 * center + 0.25 * full`), and tightened document flash-glare guard (`brightWashMeanMin = 239`, `edgeDensity < 0.06`, low dynamic range `< 28`).
- Cases cover daylight, indoor shadows, faint receipts, sparse prescriptions, an ultra-sparse pure-white 3-line Rx zero-FP guard, dark tables, 4° tilt, 2.0–6.0 px Gaussian blur (with and without ISO grain), horizontal/diagonal motion smear, glare, blank walls, fair/moreno/deep-brown skin tones, macro bokeh, eye close-up, dim indoor skin, finger-over-lens, plus 6 photorealistic degraded real-photo cases (`real-doc-sharp-lab`, `real-doc-blur-3px`, `real-doc-dark-receipt`, `real-doc-flash-washout`, `real-body-blur-4px`, `real-body-very-dark`).
- **Score: `35/35 (100.0%)`**

### On-Device OCR + Philippine PII Detection (13 synthetic documents)

- Preprocessing (`src/core/ocr-preprocess.ts`): temporary shadow/crease normalization (`BG_GRID_LONG_EDGE = 112`, `BG_BLUR_RADIUS = 3`), background-preserving contrast stretch (snapping near-background grain/guilloche pixels `>= 228` to white), automatic skew deskewing (`±10°` horizontal projection-profile variance with exact inverse bounding-box unrotation), and `1100–1400 px` sizing (never mutates the photo shown to the doctor).
- Detects PH mobile/landline (`09XX`, `+63`, `(02)`), emails, standalone/labeled IDs (PhilHealth, TIN, SSS, UMID/CRN, PhilSys PSN, OSCA, PWD, MRN, HMO, Hospital/Chart/ID No. — including space-separated faded hyphens), Names (EN + `Pangalan`/`Pasyente`/`Px:` + glare-corrupted `NAWE:`/`NANE:`/`:`), Addresses (EN + `Tirahan`, 2-line wrapped), Birth Dates (EN + Filipino months `Enero`–`Disyembre` + `Kapanganakan`/`D.0.B:`), and glare-garbled labeled phone numbers (`CP No.:`, `Mob.:`).
- Cases include standard labs, tilted shadowed phone shots, prescriptions, Taglish summaries, stacked colonless forms, faint thermal receipts, dense ER headers, harsh noisy shadows, `720×540` low-res screenshots, two-column forms, slanted/italic Filipino prescriptions, and two clinical-only negative controls (including CBC/chemistry ranges, BP, order date, and `Verified by: Dr. Marco Santos, RMT`).
- **Category recall: `46/46 (100.0%)`**
- **Solid-black pixel coverage: `46/46 (100.0%)`**
- **Clinical values preserved: `16/16 (100.0%)`**
- **Negative-control false positives: `0`** (across 2 negative controls)
- Measured desktop/headless runtime: `~2.9–4.0 s` per synthetic document.

### On-Device Face Detection (10 cases, MediaPipe `0.10.18` CPU WASM)

- Method: 3-pass overlapping multi-scale pyramid reusing a single loaded BlazeFace short-range detector on both `body` and `document` photos: full-frame (`1×1`, `maxEdge = 640`, `minScore = 0.48`), medium tiles (`2×2`, `overlap = 0.25`, `maxEdge = 384`, `minScore = 0.55`), and aspect-aware fine tiles (`3×3` / `3×2` / `2×3`, `overlap = 0.30`, `maxEdge = 320`, `minScore = 0.62`, `maxTileFraction = 0.65`), with aspect-ratio filtering (`0.55..1.85`), unclipped-first IoU/containment NMS, and left-to-right numbering (`Face 1`, `Face 2`, ...).
- Cases: upright portrait, 25°-tilted portrait, 3-person varying-depth room scene (15%, 9%, 6.5% + 18° tilt), 4-person group across tile seams, tall `9:16` frame with 2 small faces, dim indoor portrait (`0.45×` brightness), midground face with hand near chin, document with embedded `260×260` ID headshot (`document`), skin-rash negative control, and dense CBC document negative control.
- **Score: `10/10 (100.0%)`** (exact face count match on every case)
- **False-positive faces: `0`**
- Every detected face starts as **Suggested (not covered)** until tapped, and the status headline updates live as faces are covered.
- Measured runtime (`npm run benchmark`, headless Chromium): `~2.0–2.3 s` end-to-end per `body` photo including page load and per-row event-loop yielding (with live progress bar), `~3.6 s` for `document` with sequential OCR + face detection.

### Photorealistic Generated Stress Benchmark (4 images, real `dist/` + WASM)

Generated fictional smartphone-style photos visually verified before testing (all stored in `tests/fixtures/`):

- `photo-group-3-room` (`synthetic-group-room.jpg`, `body`): 3 Filipino young adults at staggered room depths — `clarity=clear`, **`faces=3/3`**, `unforced=true`, `2330 ms`.
- `photo-glasses-selfie` (`synthetic-glasses-selfie.jpg`, `body`): Filipino adult wearing eyeglasses with mild head tilt — `clarity=clear`, **`faces=1/1`**, `unforced=true`, `2288 ms`.
- `photo-lab-paper` (`synthetic-lab-photo.jpg`, `document`): angled printed lab slip on wood table with soft diagonal shadow — `clarity=clear`, **`faces=0/0`**, **`ocr=5/5`** (`Name`, `Birth date`, `Phone number`, `ID number`, `Address`), clinical values untouched, `4358 ms`.
- `photo-skin-forearm-nonface` (`synthetic-skin-forearm.jpg`, `body`): close-up bare forearm with mild reddish dry skin patch — `clarity=clear`, **`faces=0/0`**, `unforced=true`, `2231 ms`.
- **Score: `4/4 (100.0%)`**

### Real-World Messy Photo Stress Benchmark (4 brutal images, real `dist/` + WASM)

Fictional smartphone photos simulating real-world capture messiness (creases, laminated glare, strong tilt, dim noisy clutter):

- `messy-thermal-receipt` (`messy-thermal-receipt.jpg`, `document`): wrinkled, creased, faded gray thermal receipt with space-separated PhilHealth ID — `clarity=clear`, **`faces=0/0`**, **`ocr=3/3`** (`Name`, `Phone number`, `ID number`), `5145 ms`.
- `messy-laminated-id-glare` (`messy-laminated-id-glare.jpg`, `document`): laminated member ID card with diagonal white glare across `NAME:` + guilloche pattern + embedded headshot — `clarity=clear`, **`faces=1/1`**, **`ocr=4/4`** (`Name`, `Birth date`, `ID number`, `Address`), `7287 ms`.
- `messy-skewed-lab-7deg` (`messy-skewed-lab-7deg.jpg`, `document`): ~7–8° tilted printed outpatient lab report on dark cluttered desk under warm lamp — `clarity=clear`, **`faces=0/0`**, **`ocr=4/4`** (`Name`, `Birth date`, `Phone number`, `ID number`), `4896 ms`.
- `messy-dim-group-clutter` (`messy-dim-group-clutter.jpg`, `body`): dim warm-lit evening cluttered room with 3 family members + framed wall photos — `clarity=clear`, **`faces=3/3`**, `unforced=true`, `2272 ms`.
- **Score: `4/4 (100.0%)`**
- *Speed note:* Deskewing and scanning full-scene textured wood/guilloche backgrounds add extra OCR work (`~4.9–7.3 s` in headless Chromium; longer on budget phones). Background prefetch removes the cold-start download delay, and **Skip scan** stays responsive throughout.

---

## Honest Limitations (False Rejects & Missed Details)

These benchmarks test **synthetic** (and one generated fictional portrait) inputs. Real phone photos are messier:

1. **Handwritten prescriptions & doctors' notes:** Tesseract LSTM `eng` is tuned for printed text and will frequently miss cursive handwriting, stamped IDs, or low-contrast ballpoint ink.
2. **Real-world blur & lighting false rejects / misses:** Extreme reflections on laminated IDs, severe JPEG re-compression from messaging apps, or very shallow depth of field can trigger false blur warnings (use **Use anyway**) or miss soft focus on tiny text.
3. **Name & address coverage edge cases:** Unusual labels, unlabeled standalone names, addresses spanning 3+ lines, or names embedded inside free-text doctor notes are not guaranteed to be flagged.
4. **Face detection limits:** Even with the 3-pass overlapping pyramid, `blaze_face_short_range` works best on front-facing faces within roughly ±25–30° tilt. Side profiles, heavily occluded faces (masks, hands across eyes, sunglasses), upside-down photos, extreme tilt > ~30°, or very tiny distant crowd faces (< ~4.5% of image width) can still be missed.
5. **WebGL check for MediaPipe:** Even with `delegate: 'CPU'`, MediaPipe `0.10.18`'s image loader requires a WebGL context internally. On WebGL-disabled WebViews, face detection skips gracefully and manual covering still works.
6. **First-time download size on slow connections:** First scan loads self-hosted OCR/face WASM assets (~`6.65 MB` for OCR, ~`9.47 MB` for face detection depending on SIMD support) before caching in the service worker. On cheap Android phones, OCR can take several seconds — users can tap **Skip scan** and cover manually anytime.
7. **Always verify manually:** Hide is an assistive checklist, not a guarantee. Always inspect the Preview screen before sharing.

---

## Development, Build & Verification

Requires **Node.js 22+** (tested on Node `v24.22.1`) and Chromium (`/usr/bin/chromium`) for E2E/benchmark runs.

```bash
npm install
npm run dev        # Copies self-hosted vendor assets and starts Vite dev server
npm run build      # Type-checks (tsc --noEmit) and builds dist/ with strict CSP
npm test           # Runs all unit tests + export E2E + hackathon stress/chaos E2E
npm run test:unit  # Fast unit tests only
npm run test:e2e   # Playwright E2E + hackathon stress suites (run after npm run build)
npm run benchmark  # Runs 35 clarity + 13 OCR + 10 face + 4 photorealistic + 4 messy benchmarks
```

Vendor assets (`public/vendor/`) are automatically copied by `scripts/copy-vendor.ts` on `predev` and `prebuild`, and are gitignored.

---

## Deployment & Testing on Android / Waydroid

### GitHub Pages Deployment (configured)

This repository ships [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml), `.nvmrc` (Node `22`), and `public/.nojekyll` for automated 24/7 free HTTPS hosting on **GitHub Pages**:

1. Push this repo to a **public** GitHub repository (`main` branch).
2. Open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Wait for the **Deploy to GitHub Pages** workflow to finish (runs `npm ci`, `npm run test:unit`, `npm run build`, and uploads `dist/`). Your site will be live at `https://<username>.github.io/<repo>/`.

> **Security header note:** GitHub Pages ignores `_headers` files. Hide still enforces its strict CSP via `<meta http-equiv="Content-Security-Policy">` in `dist/index.html` (blocking all external network requests), while HTTP-only headers (`frame-ancestors 'none'`, `COOP`, `CORP`, `HSTS`) require a host that applies `public/_headers` (such as **Cloudflare Pages** or **Netlify** with build command `npm run build`, output directory `dist`, `NODE_VERSION=22`).

### Local Preview & Phone Testing

Start the built preview server (with strict CSP headers enabled):

```bash
npm run build && npm run preview
```

- **Personal Android phone (USB, recommended for PWA + offline + camera):**
  ```bash
  adb reverse tcp:4173 tcp:4173
  ```
  Open `http://localhost:4173` in Chrome on your phone (treat-as-secure origin so Service Worker and camera work).
- **Android over Wi-Fi (LAN):** Open `http://<your-computer-lan-ip>:4173` (note: camera/SW require HTTPS or `localhost`).
- **Waydroid:** Open `http://172.17.0.1:4173` in the Waydroid browser.

---

## License & Third-Party Notices

- Hide source code: [MIT License](./LICENSE).
- `vendor-models/blaze_face_short_range.tflite`: Google MediaPipe Models, **Apache License 2.0** (see [`vendor-models/NOTICE.txt`](./vendor-models/NOTICE.txt)).
- `tesseract.js` & `@tesseract.js-data/eng`: Apache License 2.0.
- `@mediapipe/tasks-vision`: Apache License 2.0.
- All sample photos and lab documents in tests and benchmarks are synthetic or AI-generated fictional data.
