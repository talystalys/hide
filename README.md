<p align="center">
  <img src="./docs/banner.png" alt="Hide — Check a medical photo on your own phone before sending it to a doctor." width="100%" />
</p>

<p align="center">
  <strong><a href="https://talystalys.github.io/hide/">Live App</a></strong>
  &nbsp;·&nbsp;
  ver. 1.3.1
  &nbsp;·&nbsp;
  Offline PWA
  &nbsp;·&nbsp;
  Zero Backend
  &nbsp;·&nbsp;
  <a href="./LICENSE">MIT License</a>
</p>

Hide is a mobile-first web app built for the **E-Konsulta Christmas Hackathon 2026**. It helps patients inspect a photo **on their own phone** before sending it to a doctor — answering two practical questions:

1. **Can my doctor read this?** — flags blur, motion shake, low light, and glare with one plain fix tip.
2. **Am I sharing more than I meant to?** — detects likely personal text and faces, burns solid black covers into the pixels, and strips hidden metadata.

> [!IMPORTANT]
> Hide never diagnoses conditions or replaces medical advice. **Urgent symptoms?** Seek emergency medical care right away — do not wait to take or send a photo.

---

## Screenshots

| Capture (1-tap fictional sample) | Privacy check (Dark mode) | Clean export preview (Filipino) |
| :---: | :---: | :---: |
| <img src="./docs/screenshots/01-capture-sample.png" alt="Capture screen with fictional sample card" width="240" /> | <img src="./docs/screenshots/02-cover-dark.png" alt="Dark mode cover screen with solid black redactions" width="240" /> | <img src="./docs/screenshots/03-preview-fil.png" alt="Filipino preview screen showing clean exported image" width="240" /> |

---

## 60-Second Demo

No personal photo needed — built-in fictional samples run completely on-device:

1. Open **[Hide](https://talystalys.github.io/hide/)**, choose **English** or **Filipino**, and pick **Document**.
2. Tap **Try a sample lab result** inside the *No photo handy?* card.
3. Let **Clarity check** pass, then watch on-device OCR cover the 5 personal fields solid black while keeping `Hemoglobin`, `WBC`, and `Report Date` visible.
4. Tap **Preview clean photo** to inspect the exact metadata-free JPEG before saving or sharing.

Repeat with **Photo of my body → Try a sample group photo** to see 3-pass face detection suggest all 3 faces **without forcing covers**. Disconnect Wi-Fi after first load and reload to verify offline support.

---

## How It Works

Each screen focuses on one clear action, with large touch targets, strong contrast, and **Settings** (Light / Dark / System theme, auto-scan toggles, and advanced scan/export controls) in the top bar:

1. **Language** — English or Filipino (`FIL` / `EN` can also be toggled anytime without losing your photo).
2. **Photo type** — **Photo of my body** or **Document** (lab result, prescription, clinic slip).
3. **Take or choose a photo** — Rear camera, gallery upload, or a built-in fictional sample.
4. **Clarity check** — Tuned separately for documents vs. body photos, with one plain tip and always an option to **Use anyway**.
5. **Privacy check** — On-device OCR flags Philippine mobile/landline numbers, emails, ID numbers (PhilHealth, TIN, SSS, UMID/CRN, PhilSys PSN, OSCA, PWD, HMO, hospital/chart numbers), names, addresses, and birth dates. Face detection runs on both modes and **suggests only — never forces**. Manual draw, move, resize, and undo always work.
6. **Preview & share** — Shows the exact re-encoded clean JPEG (`hide-document-clean.jpg` or `hide-photo-clean.jpg`) and reminds you: *"Please check the photo yourself before sending."*

---

## Privacy & Security

- **Zero backend, accounts, analytics, or uploads.** OCR (`tesseract.js`) and face detection (`@mediapipe/tasks-vision` `0.10.18` + `blaze_face_short_range.tflite`, SHA-256 verified at build time) are self-hosted and run in the browser.
- **Strict Content Security Policy.** Blocks external network requests, inline scripts/attributes, embeds, and frames (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `frame-src 'none'`, `script-src-attr 'none'`).
- **Irreversible solid covers.** Redactions burn pure `#000000` directly into the exported canvas pixels — never blur or pixelation.
- **Clean re-encoded exports.** Strips EXIF, GPS, XMP (including Extended XMP), IPTC, `COM` comments, non-ICC `APP2` (e.g., MPF thumbnails), unexpected `APPn` markers, and trailing bytes after `EOI`, while correcting photo rotation.
- **Nothing stored or logged.** Originals and OCR text live only in memory and are cleared/zeroed after use. `localStorage`, `sessionStorage`, and `IndexedDB` remain empty, and app code has zero `console.*` logging.
- **Hardened uploads & copy.** Rejects SVGs, XML/HTML polyglots renamed to `.jpg`, empty files, files over `25 MB`, and images over `64 MP`. Copy never says `"safe"` or `"nothing found"`.

---

## Measured Results (`ver. 1.3.1`)

Tested in headless Chromium against the built `dist/` bundle using synthetic and generated fictional fixtures only:

| Suite | Result | Notes |
| --- | --- | --- |
| Clarity check | **35 / 35** | Documents & body photos (blur, grain, dark, glare, skin tones, degraded real photos) |
| OCR + PH PII detection | **46 / 46** | `100%` pixel coverage, `16 / 16` clinical values kept, `0` negative-control false positives |
| Face detection | **10 / 10** | Exact count across close-ups, groups, tilt, and ID headshots; `0` false positives |
| Photorealistic stress | **4 / 4** | Group room, glasses selfie, angled lab slip, forearm skin (no face) |
| Messy real-world stress | **4 / 4** | Wrinkled receipt, laminated ID glare, 7°-skewed lab slip, dim cluttered room |
| Automated tests | **89 / 89** | 57 unit + 26 export E2E + 6 hackathon stress/security tests |
| Production `npm audit` | **0 vulnerabilities** | Dev-only `vitest@3.2.7` advisories are not bundled into `dist/` |

### Honest Limitations

- **Handwritten notes & cursive prescriptions** are often missed by printed-text OCR.
- **Extreme face angles (> ~30°), side profiles, heavy occlusion, or tiny crowd faces** can still be missed.
- **Harsh reflections or heavy messaging-app compression** can cause false blur warnings (**Use anyway** is always available).
- **WebGL-less WebViews** skip MediaPipe face detection gracefully; manual covering still works.
- **First-time download size:** Self-hosted WASM/model files download once on first scan (~`6.65 MB` OCR, ~`9.47 MB` face depending on SIMD support) and are cached by the service worker for offline use.
- **Always review manually** on the Preview screen before sending any photo.

---

## Local Development & Deployment

Requires **Node.js 22+**.

```bash
npm install
npm run dev         # Start local dev server (auto-copies self-hosted vendor assets)
npm run build       # Type-check and build dist/ with strict CSP
npm run preview     # Serve dist/ locally on port 4173 with full security headers
npm test            # Run all 89 unit, E2E, and stress tests
npm run benchmark   # Run all 66 clarity, OCR, face, and messy-photo benchmarks
```

### Hosting

- **GitHub Pages (configured):** [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml) builds and publishes `dist/` automatically on pushes to `main`. In GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
- **Cloudflare Pages / Netlify:** Deploy `dist/` with build command `npm run build` and `NODE_VERSION=22` to also apply HTTP-only headers in [`public/_headers`](./public/_headers) (`frame-ancestors 'none'`, `HSTS`, `COOP`, `CORP`), which GitHub Pages does not process.

---

## License & Credits

- Hide source code: **[MIT License](./LICENSE)**
- Face model (`vendor-models/blaze_face_short_range.tflite`): Google MediaPipe Models, **Apache 2.0** ([notice](./vendor-models/NOTICE.txt))
- Libraries: `tesseract.js`, `@tesseract.js-data/eng`, and `@mediapipe/tasks-vision` (**Apache 2.0**)
- All sample photos and lab documents in this repository are synthetic or AI-generated fictional data.
