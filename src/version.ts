export const APP_VERSION = '1.3.1';

export interface UpdateEntry {
  version: string;
  title: string;
  items: readonly string[];
}

export const UPDATE_LOG: readonly UpdateEntry[] = [
  {
    version: '1.3.1',
    title: 'Security hardening & clearer sample photo cues',
    items: [
      'Added a subtle sample-photo card on Step 3 and a one-line hint on Step 2 so judges can spot the fictional demo photos quickly without cluttering patient flow.',
      'Tightened JPEG export verification to reject Extended XMP, non-ICC APP2 (MPF thumbnails), unexpected APPn segments, and trailing bytes after EOI, and capped TIFF entry parsing.',
      'Blocked SVG/XML/HTML polyglot payloads renamed to .jpg, enforced 25 MB / 64 MP upload bounds, zeroed sensitive byte buffers after use, and switched box IDs to Web Crypto.',
      'Added ReDoS/line-count bounds in PII detection, pinned the BlazeFace model SHA-256 hash during build, added Service Worker path/status allowlisting, and tightened CSP + COOP/CORP/HSTS headers.',
    ],
  },
  {
    version: '1.3.0',
    title: 'Hackathon release: 1-tap sample photos & stress hardening',
    items: [
      'Added 1-tap "Try a sample lab result" / "Try a sample group photo" buttons on Step 3 (fictional local photos only — nothing uploaded) so judges can test the full flow immediately.',
      'Hardened upload checks to reject empty files, zero-dimension images, and vector SVGs with clear error banners.',
      'Fixed scan headline updates after keyboard box deletion, cleared stale box selections after rescanning, and reset face scan progress cleanly across consecutive photos.',
      'Added a dedicated hackathon stress & chaos E2E suite verifying 1-tap samples, multi-photo isolation, corrupt uploads, mid-scan Back/language/theme switching, 360x640 Dark Mode + Filipino layout, and dist/ deployment readiness.',
    ],
  },
  {
    version: '1.2.1',
    title: 'Tightened document flash-glare check',
    items: [
      'Catches flash-washed documents with faint remaining edges (brightness > 239, low contrast spread, edge density < 0.06) without false-flagging bright crisp or sparse white prescriptions.',
      'Expanded clarity benchmark to 35 cases including degraded real-photo blur, darkness, and flash washout checks plus an ultra-sparse white document guard.',
    ],
  },
  {
    version: '1.2.0',
    title: 'Messy real-world photo accuracy & mobile responsiveness',
    items: [
      'Added automatic document deskew (projection-profile angle detection) and inverse bounding-box mapping so tilted lab photos and receipts read cleanly.',
      'Tightened shadow/crease normalization and contrast stretching for wrinkled thermal receipts and laminated ID glare.',
      'Expanded Philippine PII detection for space-separated IDs, OSCA/PWD/CRN/HMO labels, Px:/CP No.: shorthand, and glare-garbled labeled phone numbers.',
      'Added same-origin WASM prefetch (respecting Data Saver) when choosing a photo mode so scans start faster on mobile.',
      'Added per-row event-loop yielding and a live progress bar during face detection so low-end phones stay responsive.',
    ],
  },
  {
    version: '1.1.0',
    title: 'Settings, dark mode, and photorealistic stress tests',
    items: [
      'Added a Settings dialog (gear button on every screen) with Light, Dark, and System theme modes.',
      'Added session-only toggles for automatic text scan and automatic face scan, plus Advanced Settings for face scan depth, face sensitivity, clarity strictness, export size/quality, and always-open score details.',
      'Yielded briefly between multi-scale face scan passes so low-end phones stay responsive during scanning.',
      'Added photorealistic fictional stress-test fixtures covering group rooms, eyeglasses, angled lab slips, and forearm skin.',
    ],
  },
  {
    version: '1.0.1',
    title: 'Multi-scale face detection fix',
    items: [
      'Upgraded on-device face detection to a 3-pass overlapping multi-scale pyramid (full-frame, 2x2 medium tiles, and aspect-aware fine tiles) so mid-distance and background faces in group or room photos are detected reliably on both body and document photos.',
      'Improved overlap deduplication to prefer unclipped full faces and ordered detected faces left-to-right (Face 1, Face 2, Face 3).',
      'Updated the scan status headline to accurately show how many suggested faces are already covered.',
    ],
  },
  {
    version: '1.0.0',
    title: 'Hackathon release candidate',
    items: [
      'Added 2x2 quadrant fallback on documents so small embedded ID headshots are detected alongside text PII.',
      'Added strict production security headers (_headers) matching the built-in Content Security Policy.',
      'Tightened small-screen layout for 360x640 Android phones in both English and Filipino.',
      'Expanded automated verification across 28 clarity, 13 OCR, 4 face, offline PWA, and small-phone E2E checks.',
    ],
  },
  {
    version: '0.6.0',
    title: 'English and Filipino support',
    items: [
      'Added Screen 1 language picker for English and natural Filipino (Tagalog).',
      'Translated all 6 screens, clarity tips, privacy suggestions, and urgent-care notices.',
      'Added a quick top-bar language toggle so you can switch languages without losing your photo.',
    ],
  },
  {
    version: '0.5.0',
    title: 'On-device face detection',
    items: [
      'Detects faces on your phone using self-hosted MediaPipe (no internet upload).',
      'Suggests covering detected faces with one tap — never forces covering if a doctor needs to see your face.',
      'Runs automatically on body photos and after text check on documents, with full manual fallback.',
    ],
  },
  {
    version: '0.4.1',
    title: 'Benchmark-calibrated accuracy upgrade',
    items: [
      'Added adaptive sensor-noise filtering so grainy blurry body photos are caught accurately (24/24 on synthetic benchmark).',
      'Added shadow-removal and contrast normalization before OCR so dark indoor slips and low-res screenshots read cleanly.',
      'Improved Philippine PII detection for stacked labels without colons, Filipino months, OCR digit mix-ups, and multi-column headers.',
    ],
  },
  {
    version: '0.4.0',
    title: 'On-device text privacy check',
    items: [
      'Reads document text on your phone using self-hosted OCR (no internet upload).',
      'Highlights likely Philippine phone numbers, emails, ID numbers, names, addresses, and birth dates.',
      'Tap any highlighted item to cover it solid black or keep it visible.',
      'Manual covering still works even if automatic reading is skipped or fails.',
    ],
  },
  {
    version: '0.3.1',
    title: 'More accurate blur and light check',
    items: [
      'Switched to noise-resistant perceptual blur detection so camera grain does not hide blur.',
      'Focuses light and sharpness checks on the center of the photo instead of background edges.',
      'Handles faint receipts, motion blur, and all skin tones more reliably.',
      'Added an optional Show check details readout to inspect scores.',
    ],
  },
  {
    version: '0.3.0',
    title: 'Clarity check',
    items: [
      'Checks if a photo looks blurry, too dark, or too bright before you share it.',
      'Tuned separately for body photos and medical documents.',
      'Gives one plain tip to fix the photo, and always lets you choose Use anyway.',
    ],
  },
  {
    version: '0.2.0',
    title: 'Manual covering',
    items: [
      'Drag to cover private details with solid black fills burned directly into pixels.',
      'Tap any cover box to move, resize from corners, or remove it.',
      'Added Undo, Clear all, and kept covers intact when going Back from Preview.',
      'Added visible version number and update log.',
    ],
  },
  {
    version: '0.1.0',
    title: 'Camera and clean export',
    items: [
      'Choose Photo of my body or Document, then take or choose a photo.',
      'Fixes photo rotation and removes EXIF, GPS, and camera metadata.',
      'Shows exact clean copy before Share or Save.',
    ],
  },
];
