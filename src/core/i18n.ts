import type { ClarityIssueKind, Language, PhotoMode, PiiKind, RedactionBox } from '../types';

export interface CopyBundle {
  back: string;
  stepLabel: (step: number, total: number) => string;
  switchLangLabel: string;
  switchLangAria: string;
  versionAria: (ver: string) => string;
  updateLogTitle: string;
  close: string;

  urgentStrong: string;
  urgentBody: string;

  // Screen 2: Mode
  modeTitle: string;
  modeSubtitle: string;
  modeBodyTitle: string;
  modeBodyDesc: string;
  modeDocTitle: string;
  modeDocDesc: string;
  modeLabels: Record<PhotoMode, string>;
  modeSampleHint: string;
  privacyFootnote: string;

  // Screen 3: Capture
  captureTitle: string;
  captureSubtitle: string;
  captureTips: Record<PhotoMode, string>;
  takePhotoBtn: string;
  choosePhotoBtn: string;
  trySampleKicker: string;
  trySampleTag: string;
  trySampleBtn: Record<PhotoMode, string>;
  trySampleNote: string;
  errorSampleLoad: string;
  preparingPhoto: string;
  errorInvalidType: string;
  errorFileTooLarge: string;
  errorDecodeFailed: string;
  errorEncodeFailed: string;
  errorMetadataNotStripped: string;
  errorGenericOpen: string;
  errorGenericExport: string;

  // Screen 4: Clarity
  clarityTitle: string;
  claritySubtitle: (mode: PhotoMode) => string;
  clarityOkTitle: string;
  clarityOkSub: string;
  clarityWarnTitle: string;
  clarityWarnSub: string;
  clarityIssueLabels: Record<ClarityIssueKind, string>;
  clarityTipLabel: string;
  clarityTips: Record<PhotoMode, Record<ClarityIssueKind, string>>;
  clarityContinueBtn: string;
  clarityRetakeBtn: string;
  clarityUseAnywayBtn: string;
  clarityDetailsSummary: string;
  clarityMetricSharpness: string;
  clarityMetricSharpnessValue: (score: number, target: number) => string;
  clarityMetricBrightness: string;
  clarityMetricContrast: string;
  clarityMetricDarkGlare: string;
  clarityMetricDarkGlareValue: (darkPct: number, glarePct: number) => string;

  // Screen 5: Cover
  coverTitle: string;
  coverSubtitle: string;
  coverCount: (count: number) => string;
  coverHintSelected: string;
  coverHintSolid: string;
  canvasAriaLabel: string;
  undoBtn: string;
  removeCoverBtn: string;
  clearAllBtn: string;
  previewBtn: string;
  creatingCleanCopy: string;

  // OCR / Face panel
  scanLoadingOcr: (pct: number | null) => string;
  scanReadingOcr: (pct: number) => string;
  scanCheckingFaces: (pct: number | null) => string;
  scanSkipBtn: string;
  scanOptionalHeadline: string;
  scanBtnLabel: string;
  scanAgainLabel: string;
  scanRetryLabel: string;
  scanHeadlineBoth: (ocrCount: number, faceCount: number) => string;
  scanHeadlineOcr: (ocrCount: number) => string;
  scanHeadlineFace: (faceCount: number, coveredFaceCount?: number) => string;
  scanHeadlineDone: string;
  scanHeadlineFailed: string;
  scanHeadlineSkipped: string;
  scanNoticeBoth: string;
  scanNoticeOcr: string;
  scanNoticeFace: string;
  scanNoticeDefault: string;

  // Suggestions
  suggestionsHeading: string;
  piiLabels: Record<PiiKind, string>;
  faceLabelSingle: string;
  faceLabelNumbered: (n: number) => string;
  genericDetailLabel: string;
  statusCovered: string;
  statusKept: string;
  statusSuggested: string;

  // Screen 6: Preview
  previewTitle: string;
  previewSubtitle: string;
  previewImgAlt: (mode: PhotoMode) => string;
  previewMetaRemovedOnly: string;
  previewMetaCoveredAndRemoved: (count: number) => string;
  previewCautionTitle: string;
  previewCautionSub: string;
  sharePhotoBtn: string;
  savePhotoBtn: string;
  checkAnotherBtn: string;
  feedbackShared: string;
  feedbackShareFallback: (filename: string) => string;
  feedbackSaved: (filename: string) => string;

  // Settings & Advanced Settings
  settingsAria: string;
  settingsTitle: string;
  settingsAppearanceTitle: string;
  settingsThemeLabel: string;
  settingsThemeSystem: string;
  settingsThemeLight: string;
  settingsThemeDark: string;
  settingsAutoTitle: string;
  settingsAutoOcrLabel: string;
  settingsAutoOcrDesc: string;
  settingsAutoFaceLabel: string;
  settingsAutoFaceDesc: string;
  settingsOn: string;
  settingsOff: string;
  settingsAdvancedSummary: string;
  settingsFaceDepthLabel: string;
  settingsFaceDepthDesc: string;
  settingsDepthFast: string;
  settingsDepthBalanced: string;
  settingsDepthThorough: string;
  settingsFaceSensLabel: string;
  settingsFaceSensDesc: string;
  settingsSensStandard: string;
  settingsSensHighRecall: string;
  settingsSensLowFp: string;
  settingsClarityLabel: string;
  settingsClarityDesc: string;
  settingsClarityLenient: string;
  settingsClarityStandard: string;
  settingsClarityStrict: string;
  settingsExportSizeLabel: string;
  settingsExportSizeDesc: string;
  settingsSizeStandard: string;
  settingsSizeCompact: string;
  settingsExportQualityLabel: string;
  settingsExportQualityDesc: string;
  settingsQualityStandard: string;
  settingsQualityHigh: string;
  settingsAlwaysDetailsLabel: string;
  settingsAlwaysDetailsDesc: string;
  settingsSessionNote: string;
  settingsResetBtn: string;
}

export const EN_COPY: CopyBundle = {
  back: 'Back',
  stepLabel: (step, total) => `Step ${step} of ${total}`,
  switchLangLabel: 'FIL',
  switchLangAria: 'Switch language to Filipino',
  versionAria: (ver) => `Version ${ver}, open update log`,
  updateLogTitle: 'Update log',
  close: 'Close',

  urgentStrong: 'Urgent symptoms? ',
  urgentBody: 'Get medical care now — do not wait to take or send a photo.',

  modeTitle: 'What are you taking a photo of?',
  modeSubtitle: 'Choose one to prepare a clean copy before you send it to a doctor.',
  modeBodyTitle: 'Photo of my body',
  modeBodyDesc: 'Skin, rash, wound, swelling, or eye',
  modeDocTitle: 'Document',
  modeDocDesc: 'Lab result, prescription, or clinic note',
  modeLabels: {
    body: 'Photo of my body',
    document: 'Document',
  },
  modeSampleHint: 'No photo handy? Built-in fictional samples are ready on the next step.',
  privacyFootnote: 'Checked on your phone only. Your original photo is not uploaded or saved.',

  captureTitle: 'Take or choose a photo',
  captureSubtitle: 'Location and camera details will be removed from the copy you send.',
  captureTips: {
    body: 'Use bright, even light and hold the camera steady so details are clear.',
    document: 'Lay the paper flat in even light. Keep all four corners inside the frame.',
  },
  takePhotoBtn: 'Take a photo',
  choosePhotoBtn: 'Choose from phone',
  trySampleKicker: 'No photo handy?',
  trySampleTag: 'Sample',
  trySampleBtn: {
    body: 'Try a sample group photo',
    document: 'Try a sample lab result',
  },
  trySampleNote: 'Uses a fictional sample photo on this device — nothing is uploaded.',
  errorSampleLoad: 'Could not load the sample photo. Please choose a photo from your phone.',
  preparingPhoto: 'Preparing photo…',
  errorInvalidType: 'Please choose a photo file (JPG, PNG, or WebP).',
  errorFileTooLarge: 'This photo file is too large for this browser. Please choose a smaller photo.',
  errorDecodeFailed: 'Could not open this image. Please try another photo.',
  errorEncodeFailed: 'Could not create a clean photo copy. Please try again.',
  errorMetadataNotStripped: 'Could not confirm that photo details were removed.',
  errorGenericOpen: 'Could not open this photo. Please try another photo.',
  errorGenericExport: 'Could not prepare the clean photo. Please try again.',

  clarityTitle: 'Can a doctor read this?',
  claritySubtitle: (mode) =>
    `Quick check for your ${mode === 'document' ? 'document' : 'body photo'}.`,
  clarityOkTitle: 'Photo looks clear enough to check',
  clarityOkSub: 'Look closely yourself to make sure small numbers or details are readable.',
  clarityWarnTitle: 'This photo may be hard to read',
  clarityWarnSub: 'You can retake it for a clearer shot, or continue with this photo.',
  clarityIssueLabels: {
    too_dark: 'Too dark',
    too_bright: 'Too bright',
    blurry: 'Looks blurry',
  },
  clarityTipLabel: 'How to fix it',
  clarityTips: {
    document: {
      too_dark: 'Move closer to a window or turn on a room light, and keep your phone shadow off the page.',
      too_bright: 'Turn off the camera flash and tilt the page slightly so glare disappears.',
      blurry: 'Rest your elbows on the table, tap the text to focus, and hold still while taking the photo.',
    },
    body: {
      too_dark: 'Move near a window or bright light so the area is evenly lit without harsh shadows.',
      too_bright: 'Step out of direct sunlight or turn off the flash so details do not wash out.',
      blurry: 'Hold the phone steady about 15 to 20 cm away, tap the spot to focus, and wait a moment before taking the photo.',
    },
  },
  clarityContinueBtn: 'Continue to cover details',
  clarityRetakeBtn: 'Retake or choose another',
  clarityUseAnywayBtn: 'Use anyway',
  clarityDetailsSummary: 'Show check details',
  clarityMetricSharpness: 'Sharpness',
  clarityMetricSharpnessValue: (score, target) => `${score} / 100 (target ${target}+)`,
  clarityMetricBrightness: 'Brightness',
  clarityMetricContrast: 'Contrast spread',
  clarityMetricDarkGlare: 'Dark / glare',
  clarityMetricDarkGlareValue: (darkPct, glarePct) => `${darkPct}% dark · ${glarePct}% glare`,

  coverTitle: 'Cover private details',
  coverSubtitle: 'Drag over names, numbers, IDs, or faces to cover them solid black. Tap a box to move, resize, or remove it.',
  coverCount: (count) =>
    count === 0
      ? 'No covers added yet'
      : count === 1
        ? '1 area covered'
        : `${count} areas covered`,
  coverHintSelected: 'Box selected',
  coverHintSolid: 'Solid black',
  canvasAriaLabel: 'Photo covering area. Drag to cover private details with solid black boxes.',
  undoBtn: 'Undo',
  removeCoverBtn: 'Remove cover',
  clearAllBtn: 'Clear all',
  previewBtn: 'Preview clean photo',
  creatingCleanCopy: 'Creating clean copy…',

  scanLoadingOcr: (pct) => (pct === null ? 'Loading text reader…' : `Loading text reader… ${pct}%`),
  scanReadingOcr: (pct) => `Checking text on photo… ${pct}%`,
  scanCheckingFaces: (pct) =>
    pct === null
      ? 'Checking for faces on photo…'
      : `Checking for faces on photo… ${pct}%`,
  scanSkipBtn: 'Skip scan',
  scanOptionalHeadline: 'Optional: check photo for text',
  scanBtnLabel: 'Scan for text',
  scanAgainLabel: 'Scan again',
  scanRetryLabel: 'Scan text',
  scanHeadlineBoth: (ocrCount, faceCount) =>
    `Found ${ocrCount} text ${ocrCount === 1 ? 'detail' : 'details'} and ${faceCount} ${faceCount === 1 ? 'face' : 'faces'}`,
  scanHeadlineOcr: (ocrCount) =>
    `Found ${ocrCount} possible ${ocrCount === 1 ? 'detail' : 'details'}`,
  scanHeadlineFace: (faceCount, coveredFaceCount = 0) => {
    const noun = faceCount === 1 ? 'face' : 'faces';
    if (coveredFaceCount <= 0) {
      return `${faceCount} ${noun} suggested (not covered yet)`;
    }
    if (coveredFaceCount >= faceCount) {
      return `${faceCount} ${noun} covered`;
    }
    return `${coveredFaceCount} of ${faceCount} faces covered`;
  },
  scanHeadlineDone: 'Automatic check finished',
  scanHeadlineFailed: 'Automatic check could not finish',
  scanHeadlineSkipped: 'Automatic check skipped',
  scanNoticeBoth: 'Faces are only suggested, never forced. Tap each item to cover or keep it, and please check the photo yourself.',
  scanNoticeOcr: 'Tap each item to cover or keep it, and please check the photo yourself.',
  scanNoticeFace: 'Tap Face below (or tap the box) to cover it if needed. Please check the photo yourself.',
  scanNoticeDefault: 'Please check the photo yourself and drag over any private details.',

  suggestionsHeading: 'Suggested covers (tap to switch)',
  piiLabels: {
    phone: 'Phone number',
    email: 'Email address',
    id_number: 'ID number',
    name: 'Name',
    address: 'Address',
    birth_date: 'Birth date',
  },
  faceLabelSingle: 'Face',
  faceLabelNumbered: (n) => `Face ${n}`,
  genericDetailLabel: 'Possible detail',
  statusCovered: 'Covered',
  statusKept: 'Kept',
  statusSuggested: 'Suggested',

  previewTitle: 'Check this copy before sending',
  previewSubtitle: 'This is the exact file that will be shared or saved.',
  previewImgAlt: (mode) =>
    `Clean ${mode === 'document' ? 'document' : 'photo of my body'} preview`,
  previewMetaRemovedOnly: 'Photo details and location removed',
  previewMetaCoveredAndRemoved: (count) =>
    `${count} ${count === 1 ? 'area' : 'areas'} covered solid black · Photo details and location removed`,
  previewCautionTitle: 'Please check the photo yourself before sending.',
  previewCautionSub: 'Make sure it is clear and does not show private details you want to keep hidden.',
  sharePhotoBtn: 'Share photo',
  savePhotoBtn: 'Save to phone',
  checkAnotherBtn: 'Check another photo',
  feedbackShared: 'Ready — sent to your share app.',
  feedbackShareFallback: (filename) => `Sharing is not available here. Saved as ${filename}.`,
  feedbackSaved: (filename) => `Saved as ${filename}`,

  settingsAria: 'Open settings',
  settingsTitle: 'Settings',
  settingsAppearanceTitle: 'Appearance',
  settingsThemeLabel: 'Theme',
  settingsThemeSystem: 'System',
  settingsThemeLight: 'Light',
  settingsThemeDark: 'Dark',
  settingsAutoTitle: 'Automatic checks',
  settingsAutoOcrLabel: 'Auto-scan text on documents',
  settingsAutoOcrDesc: 'Read printed names, IDs, numbers, and addresses automatically.',
  settingsAutoFaceLabel: 'Auto-suggest faces',
  settingsAutoFaceDesc: 'Suggest covering detected faces without forcing it.',
  settingsOn: 'On',
  settingsOff: 'Off',
  settingsAdvancedSummary: 'Advanced settings',
  settingsFaceDepthLabel: 'Face scan depth',
  settingsFaceDepthDesc: 'Thorough checks more overlapping tiles for tiny background faces.',
  settingsDepthFast: 'Fast',
  settingsDepthBalanced: 'Balanced',
  settingsDepthThorough: 'Thorough',
  settingsFaceSensLabel: 'Face detection sensitivity',
  settingsFaceSensDesc: 'Higher recall catches harder angles; fewer false hits is stricter.',
  settingsSensStandard: 'Standard',
  settingsSensHighRecall: 'More recall',
  settingsSensLowFp: 'Stricter',
  settingsClarityLabel: 'Clarity check strictness',
  settingsClarityDesc: 'Adjusts how easily blurry photos trigger a warning.',
  settingsClarityLenient: 'Lenient',
  settingsClarityStandard: 'Standard',
  settingsClarityStrict: 'Strict',
  settingsExportSizeLabel: 'Max export photo size',
  settingsExportSizeDesc: 'Compact uses less memory and smaller files on slow phones.',
  settingsSizeStandard: 'Standard',
  settingsSizeCompact: 'Compact',
  settingsExportQualityLabel: 'JPEG export quality',
  settingsExportQualityDesc: 'High keeps finer detail for lab results; larger file size.',
  settingsQualityStandard: 'Standard',
  settingsQualityHigh: 'High',
  settingsAlwaysDetailsLabel: 'Always show clarity scores',
  settingsAlwaysDetailsDesc: 'Open the check details section automatically on Step 4.',
  settingsSessionNote: 'Settings apply for this visit only and are not saved to device storage.',
  settingsResetBtn: 'Reset to defaults',
};

export const FIL_COPY: CopyBundle = {
  back: 'Bumalik',
  stepLabel: (step, total) => `Hakbang ${step} ng ${total}`,
  switchLangLabel: 'EN',
  switchLangAria: 'Palitan ang wika sa English',
  versionAria: (ver) => `Bersyon ${ver}, buksan ang talaan ng mga pagbabago`,
  updateLogTitle: 'Mga pagbabago',
  close: 'Isara',

  urgentStrong: 'Malubha o emergency ba ang nararamdaman? ',
  urgentBody: 'Magpatingin po agad sa doktor — huwag nang maghintay para mag-litrato o magpadala.',

  modeTitle: 'Ano po ang kukunan ng litrato?',
  modeSubtitle: 'Pumili ng isa para maihanda ang malinis na kopya bago ipadala sa doktor.',
  modeBodyTitle: 'Litrato ng katawan',
  modeBodyDesc: 'Balat, pantal, sugat, pamamaga, o mata',
  modeDocTitle: 'Dokumento',
  modeDocDesc: 'Resulta ng lab, reseta, o sulat mula sa klinika',
  modeLabels: {
    body: 'Litrato ng katawan',
    document: 'Dokumento',
  },
  modeSampleHint: 'Walang litrato ngayon? May nakahandang pekeng halimbawa sa susunod na hakbang.',
  privacyFootnote: 'Sa cellphone mo lang sinusuri. Hindi ina-upload o sine-save ang orihinal na litrato.',

  captureTitle: 'Kumuha o pumili ng litrato',
  captureSubtitle: 'Tatanggalin ang lokasyon at detalye ng camera sa kopyang ipapadala.',
  captureTips: {
    body: 'Gumamit ng maliwanag at pantay na ilaw, at hawakan nang steady ang cellphone.',
    document: 'Ilapag nang patag ang papel sa pantay na ilaw. Isama ang apat na sulok sa kuha.',
  },
  takePhotoBtn: 'Kumuha ng litrato',
  choosePhotoBtn: 'Pumili sa cellphone',
  trySampleKicker: 'Walang litrato ngayon?',
  trySampleTag: 'Halimbawa',
  trySampleBtn: {
    body: 'Subukan ang halimbawang litrato',
    document: 'Subukan ang halimbawang lab result',
  },
  trySampleNote: 'Gumagamit ng pekeng halimbawang litrato sa cellphone mo lang — walang ina-upload.',
  errorSampleLoad: 'Hindi mabuksan ang halimbawang litrato. Pumili na lang ng litrato sa cellphone mo.',
  preparingPhoto: 'Inihahanda ang litrato…',
  errorInvalidType: 'Pumili po ng file na litrato (JPG, PNG, o WebP).',
  errorFileTooLarge: 'Masyadong malaki ang file ng litrato para buksan dito. Pumili po ng mas maliit na litrato.',
  errorDecodeFailed: 'Hindi mabuksan ang litratong ito. Subukan po ang iba.',
  errorEncodeFailed: 'Hindi nagawa ang malinis na kopya. Pakisubukan po ulit.',
  errorMetadataNotStripped: 'Hindi makumpirma na natanggal ang detalye ng litrato.',
  errorGenericOpen: 'Hindi mabuksan ang litratong ito. Subukan po ang iba.',
  errorGenericExport: 'Hindi maihanda ang malinis na kopya. Pakisubukan po ulit.',

  clarityTitle: 'Mababasa ba ito ng doktor?',
  claritySubtitle: (mode) =>
    `Mabilis na pagsusuri para sa iyong ${mode === 'document' ? 'dokumento' : 'litrato ng katawan'}.`,
  clarityOkTitle: 'Mukhang malinaw ang litrato',
  clarityOkSub: 'Tingnan po nang mabuti kung mababasa ang maliliit na numero o detalye.',
  clarityWarnTitle: 'Baka mahirap basahin ang litratong ito',
  clarityWarnSub: 'Puwede kang kumuha ulit para mas malinaw, o ituloy gamit ang litratong ito.',
  clarityIssueLabels: {
    too_dark: 'Masyadong madilim',
    too_bright: 'Masyadong maliwanag',
    blurry: 'Malabo',
  },
  clarityTipLabel: 'Paano ayusin',
  clarityTips: {
    document: {
      too_dark: 'Lumapit sa bintana o magbukas ng ilaw, at iwasang matakpan ng anino ang papel.',
      too_bright: 'Patayin ang flash at itagilid nang kaunti ang papel para mawala ang silaw.',
      blurry: 'Ipatong ang siko sa mesa, i-tap ang sulat para mag-focus, at huwag gumalaw habang kumukuha.',
    },
    body: {
      too_dark: 'Lumapit sa bintana o maliwanag na ilaw para pantay ang liwanag at walang matinding anino.',
      too_bright: 'Umiwas sa direktang araw o patayin ang flash para hindi mamuti ang mga detalye.',
      blurry: 'Hawakan nang steady ang cellphone mga 15 hanggang 20 cm ang layo, i-tap para mag-focus, at maghintay sandali bago kumuha.',
    },
  },
  clarityContinueBtn: 'Ituloy sa pagtakip ng detalye',
  clarityRetakeBtn: 'Kumuha ulit o pumili ng iba',
  clarityUseAnywayBtn: 'Gamitin pa rin',
  clarityDetailsSummary: 'Tingnan ang detalye ng pagsusuri',
  clarityMetricSharpness: 'Linaw',
  clarityMetricSharpnessValue: (score, target) => `${score} / 100 (target ${target}+)`,
  clarityMetricBrightness: 'Liwanag',
  clarityMetricContrast: 'Saklaw ng contrast',
  clarityMetricDarkGlare: 'Dilim / silaw',
  clarityMetricDarkGlareValue: (darkPct, glarePct) => `${darkPct}% dilim · ${glarePct}% silaw`,

  coverTitle: 'Takpan ang pribadong detalye',
  coverSubtitle: 'I-drag ang daliri sa pangalan, numero, ID, o mukha para takpan ng purong itim. I-tap ang kahon para ilipat, palakihin, o tanggalin.',
  coverCount: (count) =>
    count === 0
      ? 'Wala pang nakatakip na bahagi'
      : count === 1
        ? '1 bahaging nakatakip'
        : `${count} bahaging nakatakip`,
  coverHintSelected: 'Napili ang kahon',
  coverHintSolid: 'Purong itim',
  canvasAriaLabel: 'Lugar ng pagtakip ng litrato. I-drag para takpan ng purong itim ang pribadong detalye.',
  undoBtn: 'I-undo',
  removeCoverBtn: 'Tanggalin',
  clearAllBtn: 'Alisin lahat',
  previewBtn: 'Silipin ang malinis na litrato',
  creatingCleanCopy: 'Ginagawa ang malinis na kopya…',

  scanLoadingOcr: (pct) =>
    pct === null ? 'Binubuksan ang tagabasa ng sulat…' : `Binubuksan ang tagabasa ng sulat… ${pct}%`,
  scanReadingOcr: (pct) => `Sinusuri ang sulat sa litrato… ${pct}%`,
  scanCheckingFaces: (pct) =>
    pct === null
      ? 'Sinusuri kung may mukha sa litrato…'
      : `Sinusuri kung may mukha sa litrato… ${pct}%`,
  scanSkipBtn: 'Laktawan',
  scanOptionalHeadline: 'Opsyonal: suriin ang sulat sa litrato',
  scanBtnLabel: 'Suriin ang sulat',
  scanAgainLabel: 'Suriin ulit',
  scanRetryLabel: 'Suriin ang sulat',
  scanHeadlineBoth: (ocrCount, faceCount) =>
    `May ${ocrCount} posibleng detalye ng sulat at ${faceCount} ${faceCount === 1 ? 'mukha' : 'mukhang'} iminungkahi`,
  scanHeadlineOcr: (ocrCount) => `May ${ocrCount} posibleng detalye ng sulat`,
  scanHeadlineFace: (faceCount, coveredFaceCount = 0) => {
    if (coveredFaceCount <= 0) {
      return `May ${faceCount} iminungkahing mukha (hindi pa nakatakip)`;
    }
    if (coveredFaceCount >= faceCount) {
      return `${faceCount} mukha ang nakatakip`;
    }
    return `${coveredFaceCount} sa ${faceCount} mukha ang nakatakip`;
  },
  scanHeadlineDone: 'Tapos na ang awtomatikong pagsusuri',
  scanHeadlineFailed: 'Hindi natapos ang awtomatikong pagsusuri',
  scanHeadlineSkipped: 'Nilaktawan ang awtomatikong pagsusuri',
  scanNoticeBoth: 'Mungkahi lang ang pagtakip ng mukha at hindi sapilitan. I-tap ang bawat isa para takpan o ipakita, at pakisuri po mismo ang litrato.',
  scanNoticeOcr: 'I-tap ang bawat isa para takpan o ipakita, at pakisuri po mismo ang litrato.',
  scanNoticeFace: 'I-tap ang Mukha sa ibaba (o ang kahon) kung gusto mong takpan. Pakisuri po mismo ang litrato.',
  scanNoticeDefault: 'Pakisuri po mismo ang litrato at i-drag ang daliri sa anumang pribadong detalye.',

  suggestionsHeading: 'Mga mungkahing takip (i-tap para palitan)',
  piiLabels: {
    phone: 'Numero ng telepono',
    email: 'Email',
    id_number: 'Numero ng ID',
    name: 'Pangalan',
    address: 'Tirahan',
    birth_date: 'Petsa ng kapanganakan',
  },
  faceLabelSingle: 'Mukha',
  faceLabelNumbered: (n) => `Mukha ${n}`,
  genericDetailLabel: 'Posibleng detalye',
  statusCovered: 'Nakatakip',
  statusKept: 'Ipinapakita',
  statusSuggested: 'Mungkahi',

  previewTitle: 'Suriin ang kopyang ito bago ipadala',
  previewSubtitle: 'Ito mismo ang eksaktong file na ibabahagi o ise-save.',
  previewImgAlt: (mode) =>
    `Malinis na ${mode === 'document' ? 'dokumento' : 'litrato ng katawan'}`,
  previewMetaRemovedOnly: 'Natanggal ang lokasyon at detalye ng camera',
  previewMetaCoveredAndRemoved: (count) =>
    `${count} ${count === 1 ? 'bahaging' : 'bahaging'} nakatakip ng purong itim · Natanggal ang lokasyon at detalye ng camera`,
  previewCautionTitle: 'Pakisuri po mismo ang litrato bago ipadala.',
  previewCautionSub: 'Siguraduhing malinaw ito at walang pribadong detalyeng hindi mo nais ibahagi.',
  sharePhotoBtn: 'Ipadala / Ibahagi',
  savePhotoBtn: 'I-save sa cellphone',
  checkAnotherBtn: 'Magsuri ng ibang litrato',
  feedbackShared: 'Handa na — naipasa sa iyong share app.',
  feedbackShareFallback: (filename) => `Hindi puwede ang direct share dito. Na-save bilang ${filename}.`,
  feedbackSaved: (filename) => `Na-save bilang ${filename}`,

  settingsAria: 'Buksan ang settings',
  settingsTitle: 'Settings',
  settingsAppearanceTitle: 'Hitsura',
  settingsThemeLabel: 'Tema',
  settingsThemeSystem: 'System',
  settingsThemeLight: 'Maliwanag',
  settingsThemeDark: 'Madilim',
  settingsAutoTitle: 'Awtomatikong pagsusuri',
  settingsAutoOcrLabel: 'Awtomatikong suriin ang sulat',
  settingsAutoOcrDesc: 'Basahin ang nakalimbag na pangalan, ID, numero, at tirahan.',
  settingsAutoFaceLabel: 'Awtomatikong imungkahi ang mukha',
  settingsAutoFaceDesc: 'Mungkahi lang ang pagtakip at hindi sapilitan.',
  settingsOn: 'Bukas',
  settingsOff: 'Sarado',
  settingsAdvancedSummary: 'Advanced settings',
  settingsFaceDepthLabel: 'Lalim ng pagsuri ng mukha',
  settingsFaceDepthDesc: 'Mas maraming bahagi ang sinusuri ng Masusi para sa maliliit na mukha.',
  settingsDepthFast: 'Mabilis',
  settingsDepthBalanced: 'Balansyado',
  settingsDepthThorough: 'Masusi',
  settingsFaceSensLabel: 'Sensitivity ng paghanap ng mukha',
  settingsFaceSensDesc: 'Mas sensitibo sa mahihirap na anggulo; Mas mahigpit para bawas maling hula.',
  settingsSensStandard: 'Karaniwan',
  settingsSensHighRecall: 'Sensitibo',
  settingsSensLowFp: 'Mahigpit',
  settingsClarityLabel: 'Higpit ng pagsuri ng linaw',
  settingsClarityDesc: 'Binabago kung gaano kadali magbabala sa malabong litrato.',
  settingsClarityLenient: 'Maluwag',
  settingsClarityStandard: 'Karaniwan',
  settingsClarityStrict: 'Mahigpit',
  settingsExportSizeLabel: 'Pinakamalaking laki ng litrato',
  settingsExportSizeDesc: 'Mas maliit ang Compact at mas magaan sa memorya ng cellphone.',
  settingsSizeStandard: 'Karaniwan',
  settingsSizeCompact: 'Compact',
  settingsExportQualityLabel: 'Kalidad ng JPEG export',
  settingsExportQualityDesc: 'Mas malinaw ang Mataas para sa lab result pero mas malaki ang file.',
  settingsQualityStandard: 'Karaniwan',
  settingsQualityHigh: 'Mataas',
  settingsAlwaysDetailsLabel: 'Laging ipakita ang detalye ng linaw',
  settingsAlwaysDetailsDesc: 'Kusang buksan ang mga marka sa Hakbang 4.',
  settingsSessionNote: 'Para lang sa pagbisitang ito ang settings at hindi sine-save sa cellphone.',
  settingsResetBtn: 'Ibalik sa dati',
};

export function getCopy(lang: Language): CopyBundle {
  return lang === 'fil' ? FIL_COPY : EN_COPY;
}

export function getPiiLabel(kind: PiiKind, lang: Language): string {
  return getCopy(lang).piiLabels[kind];
}

export function getBoxDisplayLabel(
  box: RedactionBox,
  faceIndex: number,
  totalFaces: number,
  lang: Language,
): string {
  const c = getCopy(lang);
  if (box.source === 'face') {
    return totalFaces <= 1 ? c.faceLabelSingle : c.faceLabelNumbered(faceIndex + 1);
  }
  if (box.piiKind) {
    return c.piiLabels[box.piiKind];
  }
  return box.label ?? c.genericDetailLabel;
}
