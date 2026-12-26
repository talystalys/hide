import {
  analyzeWorkingPhotoClarity,
  getClarityIssueLabel,
  getClarityTip,
} from './core/clarity';
import { runOnDeviceFaceDetection } from './core/face-detector';
import {
  EN_COPY,
  FIL_COPY,
  getBoxDisplayLabel,
  getCopy,
  type CopyBundle,
} from './core/i18n';
import {
  disposeWorkingPhoto,
  exportRedactedPhoto,
  prepareWorkingPhoto,
  revokeCleanPhoto,
  type CleanPhotoError,
} from './core/image-pipeline';
import { runOnDeviceOcr } from './core/ocr';
import {
  createDefaultSettings,
  getExportProfileForSettings,
  resolveEffectiveTheme,
  type AppSettings,
  type ClarityStrictness,
  type ExportQualityPreset,
  type ExportSizePreset,
  type FaceScanDepth,
  type FaceSensitivity,
  type ThemePreference,
} from './core/settings';
import { canShareCleanPhoto, saveCleanPhoto, shareCleanPhoto } from './core/share';
import { prefetchVendorForMode } from './core/vendor-prefetch';
import type {
  ClarityIssueKind,
  ClarityReport,
  CleanPhotoResult,
  FaceScanState,
  Language,
  OcrScanState,
  PhotoMode,
  RedactionBox,
  StepId,
  WorkingPhoto,
} from './types';
import { clear, el, formatKilobytes } from './ui/dom';
import {
  iconAlertTriangle,
  iconArrowRight,
  iconBack,
  iconBlur,
  iconBodyPhoto,
  iconBrandMark,
  iconCamera,
  iconCheckCircle,
  iconChevronRight,
  iconCoverBox,
  iconDocument,
  iconDownload,
  iconEye,
  iconEyeOff,
  iconFace,
  iconGallery,
  iconGlobe,
  iconInfo,
  iconLock,
  iconMedicalCross,
  iconMoon,
  iconRefresh,
  iconScanText,
  iconSettings,
  iconShare,
  iconSliders,
  iconSun,
  iconTrash,
  iconUndo,
  iconXCircle,
} from './ui/icons';
import { createRedactionCanvas, type RedactionCanvasHandle } from './ui/redaction-canvas';
import { APP_VERSION, UPDATE_LOG } from './version';

const MAX_HISTORY_ENTRIES = 30;
const TOTAL_STEPS = 6;

interface AppState {
  lang: Language;
  settings: AppSettings;
  step: StepId;
  mode: PhotoMode | null;
  busy: boolean;
  errorMessage: string | null;
  workingPhoto: WorkingPhoto | null;
  clarityReport: ClarityReport | null;
  ocrState: OcrScanState;
  ocrStageText: string;
  ocrProgressPct: number;
  ocrStageKind: 'loading' | 'reading' | null;
  faceState: FaceScanState;
  faceProgressPct: number;
  boxes: RedactionBox[];
  history: RedactionBox[][];
  selectedBoxId: string | null;
  cleanPhoto: CleanPhotoResult | null;
  actionFeedback: string | null;
}

function mapPipelineError(err: unknown, copy: CopyBundle, fallback: string): string {
  const code = (err as Partial<CleanPhotoError> | null)?.code;
  switch (code) {
    case 'INVALID_TYPE':
      return copy.errorInvalidType;
    case 'FILE_TOO_LARGE':
      return copy.errorFileTooLarge;
    case 'DECODE_FAILED':
      return copy.errorDecodeFailed;
    case 'ENCODE_FAILED':
      return copy.errorEncodeFailed;
    case 'METADATA_NOT_STRIPPED':
      return copy.errorMetadataNotStripped;
    default:
      return fallback;
  }
}

function cloneBoxes(boxes: readonly RedactionBox[]): RedactionBox[] {
  return boxes.map((b) => ({
    ...b,
    rect: { ...b.rect },
  }));
}

export interface HideAppHandle {
  destroy: () => void;
}

export function mountHideApp(root: HTMLElement): HideAppHandle {
  const state: AppState = {
    lang: 'en',
    settings: createDefaultSettings(),
    step: 'language',
    mode: null,
    busy: false,
    errorMessage: null,
    workingPhoto: null,
    clarityReport: null,
    ocrState: 'idle',
    ocrStageText: '',
    ocrProgressPct: 0,
    ocrStageKind: null,
    faceState: 'idle',
    faceProgressPct: 0,
    boxes: [],
    history: [],
    selectedBoxId: null,
    cleanPhoto: null,
    actionFeedback: null,
  };

  let processingRunId = 0;
  let ocrRunId = 0;
  let ocrAbortController: AbortController | null = null;
  let faceRunId = 0;
  let faceAbortController: AbortController | null = null;
  let editorHandle: RedactionCanvasHandle | null = null;
  let logDialogRef: HTMLDialogElement | null = null;
  let settingsDialogRef: HTMLDialogElement | null = null;
  let settingsBodyRef: HTMLElement | null = null;
  let advancedSettingsOpen = false;
  let faceSettingsDirty = false;
  const colorSchemeMedia =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  // Live DOM refs for the cover screen so pointer & scan updates never tear down the canvas.
  let coverCountText: HTMLElement | null = null;
  let coverHintText: HTMLElement | null = null;
  let undoBtnRef: HTMLButtonElement | null = null;
  let removeBtnRef: HTMLButtonElement | null = null;
  let clearBtnRef: HTMLButtonElement | null = null;
  let ocrContainerRef: HTMLElement | null = null;
  let suggestionsContainerRef: HTMLElement | null = null;

  function c(): CopyBundle {
    return getCopy(state.lang);
  }

  function applyDocumentLang(): void {
    document.documentElement.lang = state.lang;
  }

  function applyTheme(): void {
    const effective = resolveEffectiveTheme(
      state.settings.theme,
      colorSchemeMedia?.matches ?? false,
    );
    document.documentElement.dataset.theme = effective;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', effective === 'dark' ? '#0F1419' : '#0F5C5C');
    }
  }

  function onSystemThemeChange(): void {
    if (state.settings.theme === 'system') {
      applyTheme();
    }
  }

  colorSchemeMedia?.addEventListener('change', onSystemThemeChange);

  function abortOcr(): void {
    ocrRunId += 1;
    if (ocrAbortController) {
      ocrAbortController.abort();
      ocrAbortController = null;
    }
  }

  function abortFace(): void {
    faceRunId += 1;
    if (faceAbortController) {
      faceAbortController.abort();
      faceAbortController = null;
    }
  }

  function abortAllScans(): void {
    abortOcr();
    abortFace();
  }

  function destroyEditor(): void {
    if (editorHandle) {
      editorHandle.destroy();
      editorHandle = null;
    }
    coverCountText = null;
    coverHintText = null;
    undoBtnRef = null;
    removeBtnRef = null;
    clearBtnRef = null;
    ocrContainerRef = null;
    suggestionsContainerRef = null;
  }

  function releaseCleanPhoto(): void {
    revokeCleanPhoto(state.cleanPhoto);
    state.cleanPhoto = null;
    state.actionFeedback = null;
  }

  function releaseAllPhotos(): void {
    abortAllScans();
    destroyEditor();
    releaseCleanPhoto();
    disposeWorkingPhoto(state.workingPhoto);
    state.workingPhoto = null;
    state.clarityReport = null;
    state.ocrState = 'idle';
    state.ocrStageText = '';
    state.ocrProgressPct = 0;
    state.ocrStageKind = null;
    state.faceState = 'idle';
    state.faceProgressPct = 0;
    state.boxes = [];
    state.history = [];
    state.selectedBoxId = null;
  }

  function syncCoverControls(): void {
    const copy = c();
    const activeCount = state.boxes.reduce((n, b) => n + (b.active ? 1 : 0), 0);
    if (coverCountText) {
      coverCountText.textContent = copy.coverCount(activeCount);
    }
    if (coverHintText) {
      coverHintText.textContent = state.selectedBoxId
        ? copy.coverHintSelected
        : activeCount > 0
          ? copy.coverHintSolid
          : '';
    }
    if (undoBtnRef) {
      undoBtnRef.disabled = state.history.length === 0 || state.busy;
    }
    if (removeBtnRef) {
      removeBtnRef.disabled = state.selectedBoxId === null || state.busy;
    }
    if (clearBtnRef) {
      clearBtnRef.disabled = activeCount === 0 || state.busy;
    }
  }

  function pushHistory(previous: readonly RedactionBox[]): void {
    state.history.push(cloneBoxes(previous));
    if (state.history.length > MAX_HISTORY_ENTRIES) {
      state.history.shift();
    }
  }

  function renderOcrPanel(): void {
    const container = ocrContainerRef;
    if (!container) return;

    const copy = c();

    if (state.ocrState === 'running') {
      const liveText =
        state.ocrStageKind === 'reading'
          ? copy.scanReadingOcr(state.ocrProgressPct)
          : copy.scanLoadingOcr(state.ocrProgressPct > 0 ? state.ocrProgressPct : null);
      const widthCss = `${Math.max(6, Math.min(100, state.ocrProgressPct))}%`;

      const existing = container.firstElementChild;
      if (
        existing instanceof HTMLElement &&
        existing.classList.contains('ocr-panel') &&
        existing.dataset.panelMode === 'ocr-running' &&
        existing.dataset.lang === state.lang
      ) {
        const statusEl = existing.querySelector('[data-ocr-status-text]');
        if (statusEl) statusEl.textContent = liveText;
        const fillEl = existing.querySelector('.ocr-progress-fill');
        if (fillEl instanceof HTMLElement) fillEl.style.width = widthCss;
        return;
      }

      clear(container);
      const panel = el('div', 'ocr-panel');
      panel.setAttribute('aria-live', 'polite');
      panel.dataset.panelMode = 'ocr-running';
      panel.dataset.lang = state.lang;

      const head = el('div', 'ocr-panel-head');
      const status = el('span', 'ocr-panel-status');
      status.appendChild(el('span', 'spinner'));
      const statusText = el('span', undefined, liveText);
      statusText.dataset.ocrStatusText = 'true';
      status.appendChild(statusText);
      head.appendChild(status);

      const skipBtn = el('button', 'ocr-inline-btn', copy.scanSkipBtn);
      skipBtn.type = 'button';
      skipBtn.addEventListener('click', () => {
        abortOcr();
        state.ocrState = 'cancelled';
        state.ocrStageText = '';
        state.ocrProgressPct = 0;
        state.ocrStageKind = null;
        renderOcrPanel();
        if (state.step === 'cover' && state.faceState === 'idle') {
          startFaceScan();
        }
      });
      head.appendChild(skipBtn);
      panel.appendChild(head);

      const track = el('div', 'ocr-progress-track');
      const fill = el('div', 'ocr-progress-fill');
      fill.style.width = widthCss;
      track.appendChild(fill);
      panel.appendChild(track);

      container.appendChild(panel);
      return;
    }

    if (state.faceState === 'running') {
      const liveText = copy.scanCheckingFaces(
        state.faceProgressPct > 0 ? state.faceProgressPct : null,
      );
      const widthCss = `${Math.max(6, Math.min(100, state.faceProgressPct))}%`;

      const existing = container.firstElementChild;
      if (
        existing instanceof HTMLElement &&
        existing.classList.contains('ocr-panel') &&
        existing.dataset.panelMode === 'face-running' &&
        existing.dataset.lang === state.lang
      ) {
        const statusEl = existing.querySelector('[data-face-status-text]');
        if (statusEl) statusEl.textContent = liveText;
        const fillEl = existing.querySelector('.ocr-progress-fill');
        if (fillEl instanceof HTMLElement) fillEl.style.width = widthCss;
        return;
      }

      clear(container);
      const panel = el('div', 'ocr-panel');
      panel.setAttribute('aria-live', 'polite');
      panel.dataset.panelMode = 'face-running';
      panel.dataset.lang = state.lang;

      const head = el('div', 'ocr-panel-head');
      const status = el('span', 'ocr-panel-status');
      status.appendChild(el('span', 'spinner'));
      const statusText = el('span', undefined, liveText);
      statusText.dataset.faceStatusText = 'true';
      status.appendChild(statusText);
      head.appendChild(status);

      const skipBtn = el('button', 'ocr-inline-btn', copy.scanSkipBtn);
      skipBtn.type = 'button';
      skipBtn.addEventListener('click', () => {
        abortFace();
        state.faceState = 'cancelled';
        state.faceProgressPct = 0;
        renderOcrPanel();
      });
      head.appendChild(skipBtn);
      panel.appendChild(head);

      const track = el('div', 'ocr-progress-track');
      const fill = el('div', 'ocr-progress-fill');
      fill.style.width = widthCss;
      track.appendChild(fill);
      panel.appendChild(track);

      container.appendChild(panel);
      return;
    }

    clear(container);
    const panel = el('div', 'ocr-panel');
    panel.setAttribute('aria-live', 'polite');

    {
      const ocrCount = state.boxes.filter((b) => b.source === 'ocr').length;
      const faceCount = state.boxes.filter((b) => b.source === 'face').length;
      const coveredFaceCount = state.boxes.filter((b) => b.source === 'face' && b.active).length;
      const hasAnyScanFinished =
        state.ocrState === 'done' || state.faceState === 'done';
      const anyFailed =
        state.ocrState === 'failed' || state.faceState === 'failed';

      let headline = copy.scanOptionalHeadline;
      if (ocrCount > 0 && faceCount > 0) {
        headline = copy.scanHeadlineBoth(ocrCount, faceCount);
      } else if (ocrCount > 0) {
        headline = copy.scanHeadlineOcr(ocrCount);
      } else if (faceCount > 0) {
        headline = copy.scanHeadlineFace(faceCount, coveredFaceCount);
      } else if (hasAnyScanFinished) {
        headline = copy.scanHeadlineDone;
      } else if (anyFailed) {
        headline = copy.scanHeadlineFailed;
      } else if (state.ocrState === 'cancelled' || state.faceState === 'cancelled') {
        headline = copy.scanHeadlineSkipped;
      }

      const head = el('div', 'ocr-panel-head');
      const status = el('span', 'ocr-panel-status');
      status.appendChild(
        anyFailed
          ? iconAlertTriangle(18)
          : faceCount > 0 && ocrCount === 0
            ? iconFace(18)
            : iconScanText(18),
      );
      status.appendChild(el('span', undefined, headline));
      head.appendChild(status);

      const actionLabel =
        state.ocrState === 'idle'
          ? copy.scanBtnLabel
          : state.ocrState === 'done'
            ? copy.scanAgainLabel
            : copy.scanRetryLabel;
      const actionBtn = el('button', 'ocr-inline-btn', actionLabel);
      actionBtn.type = 'button';
      actionBtn.addEventListener('click', () => {
        if (state.settings.autoFace) {
          state.faceState = 'idle';
        }
        startOcrScan();
      });
      head.appendChild(actionBtn);
      panel.appendChild(head);

      const notice = el('div', 'ocr-notice');
      notice.appendChild(anyFailed ? iconInfo(16) : iconAlertTriangle(16));
      let noteText = copy.scanNoticeDefault;
      if (ocrCount > 0 && faceCount > 0) {
        noteText = copy.scanNoticeBoth;
      } else if (ocrCount > 0) {
        noteText = copy.scanNoticeOcr;
      } else if (faceCount > 0) {
        noteText = copy.scanNoticeFace;
      }
      notice.appendChild(el('p', undefined, noteText));
      panel.appendChild(notice);
    }

    container.appendChild(panel);
  }

  function renderSuggestionsList(): void {
    const container = suggestionsContainerRef;
    if (!container) return;
    clear(container);

    const copy = c();
    const suggested = state.boxes.filter((b) => b.source !== 'manual');
    if (suggested.length === 0) return;

    const totalFaces = suggested.filter((b) => b.source === 'face').length;
    let faceCounter = 0;

    const section = el('section', 'suggestion-section');
    section.appendChild(el('h2', 'suggestion-heading', copy.suggestionsHeading));

    const list = el('div', 'suggestion-list');
    for (const box of suggested) {
      const displayLabel = getBoxDisplayLabel(
        box,
        box.source === 'face' ? faceCounter : 0,
        totalFaces,
        state.lang,
      );
      if (box.source === 'face') faceCounter += 1;

      const btn = el(
        'button',
        `suggestion-item ${box.active ? 'suggestion-item-active' : 'suggestion-item-kept'}`,
      );
      btn.type = 'button';
      btn.dataset.boxId = box.id;
      btn.dataset.source = box.source;
      btn.setAttribute('aria-pressed', box.active ? 'true' : 'false');

      const labelWrap = el('span', 'suggestion-item-label');
      labelWrap.appendChild(
        box.source === 'face'
          ? iconFace(18)
          : box.active
            ? iconCoverBox(18)
            : iconEye(18),
      );
      labelWrap.appendChild(el('span', undefined, displayLabel));
      btn.appendChild(labelWrap);

      const keptLabel = box.source === 'face' ? copy.statusSuggested : copy.statusKept;
      const badge = el(
        'span',
        `suggestion-status ${box.active ? 'suggestion-status-covered' : 'suggestion-status-kept'}`,
      );
      badge.appendChild(box.active ? iconEyeOff(14) : iconEye(14));
      badge.appendChild(el('span', undefined, box.active ? copy.statusCovered : keptLabel));
      btn.appendChild(badge);

      btn.addEventListener('click', () => {
        toggleBoxActive(box.id);
      });
      list.appendChild(btn);
    }

    section.appendChild(list);
    container.appendChild(section);
  }

  function toggleBoxActive(boxId: string): void {
    if (state.busy) return;
    const target = state.boxes.find((b) => b.id === boxId);
    if (!target) return;
    pushHistory(state.boxes);
    const nextActive = !target.active;
    state.boxes = state.boxes.map((b) =>
      b.id === boxId ? { ...b, active: nextActive } : b,
    );
    state.selectedBoxId = nextActive ? boxId : null;
    editorHandle?.update(state.boxes, state.selectedBoxId);
    syncCoverControls();
    renderSuggestionsList();
    renderOcrPanel();
  }

  function startFaceScan(): void {
    const working = state.workingPhoto;
    if (!working) return;
    if (state.ocrState === 'running') return; // Never run OCR & Face WASM concurrently.

    abortFace();
    const runId = faceRunId;
    const controller = new AbortController();
    faceAbortController = controller;

    state.faceState = 'running';
    state.faceProgressPct = 5;
    renderOcrPanel();

    void (async () => {
      const result = await runOnDeviceFaceDetection(working, {
        signal: controller.signal,
        depth: state.settings.faceScanDepth,
        sensitivity: state.settings.faceSensitivity,
        onProgress: (p) => {
          if (runId !== faceRunId) return;
          state.faceProgressPct = Math.round(Math.max(0, Math.min(1, p)) * 100);
          renderOcrPanel();
        },
      });

      if (runId !== faceRunId) return;
      faceAbortController = null;
      state.faceProgressPct = 0;

      if (result.status === 'done') {
        const nonFaceBoxes = state.boxes.filter((b) => b.source !== 'face');
        state.boxes = [...nonFaceBoxes, ...result.boxes];
        if (state.selectedBoxId && !state.boxes.some((b) => b.id === state.selectedBoxId)) {
          state.selectedBoxId = null;
        }
        state.faceState = 'done';
        editorHandle?.update(state.boxes, state.selectedBoxId);
        syncCoverControls();
        renderSuggestionsList();
      } else {
        state.faceState = result.status;
      }
      renderOcrPanel();
    })();
  }

  function startOcrScan(): void {
    const working = state.workingPhoto;
    if (!working) return;

    abortAllScans();
    const runId = ocrRunId;
    const controller = new AbortController();
    ocrAbortController = controller;

    state.ocrState = 'running';
    state.ocrStageKind = 'loading';
    state.ocrProgressPct = 6;
    renderOcrPanel();

    void (async () => {
      const result = await runOnDeviceOcr(working, {
        signal: controller.signal,
        onProgress: (p) => {
          if (runId !== ocrRunId) return;
          state.ocrStageKind = p.stage;
          state.ocrProgressPct = Math.round(Math.max(0, Math.min(1, p.progress)) * 100);
          renderOcrPanel();
        },
      });

      if (runId !== ocrRunId) return;
      ocrAbortController = null;
      state.ocrStageKind = null;

      if (result.status === 'done') {
        const nonOcrBoxes = state.boxes.filter((b) => b.source !== 'ocr');
        state.boxes = [...nonOcrBoxes, ...result.boxes];
        if (state.selectedBoxId && !state.boxes.some((b) => b.id === state.selectedBoxId)) {
          state.selectedBoxId = null;
        }
        state.ocrState = 'done';
        state.ocrProgressPct = 100;
        editorHandle?.update(state.boxes, state.selectedBoxId);
        syncCoverControls();
        renderSuggestionsList();
      } else {
        state.ocrState = result.status;
      }
      renderOcrPanel();

      if (state.step === 'cover' && state.faceState === 'idle' && state.settings.autoFace) {
        startFaceScan();
      }
    })();
  }

  function selectLanguage(lang: Language): void {
    state.lang = lang;
    applyDocumentLang();
    state.step = 'mode';
    render(true);
  }

  function toggleLanguageInPlace(): void {
    state.lang = state.lang === 'en' ? 'fil' : 'en';
    applyDocumentLang();
    // Preserve photo, clarity report, boxes, and active OCR/Face scans across re-render.
    render(false);
  }

  function goToLanguage(): void {
    processingRunId += 1;
    state.busy = false;
    state.errorMessage = null;
    releaseAllPhotos();
    state.mode = null;
    state.step = 'language';
    render(true);
  }

  function resetToMode(): void {
    processingRunId += 1;
    state.busy = false;
    state.errorMessage = null;
    releaseAllPhotos();
    state.mode = null;
    state.step = 'mode';
    render(true);
  }

  function goToCapture(mode: PhotoMode): void {
    processingRunId += 1;
    state.busy = false;
    state.errorMessage = null;
    releaseAllPhotos();
    state.mode = mode;
    state.step = 'capture';
    render(true);
    prefetchVendorForMode(mode, {
      autoOcr: state.settings.autoOcr,
      autoFace: state.settings.autoFace,
    });
  }

  function returnToClarity(): void {
    processingRunId += 1;
    if (state.ocrState === 'running') {
      abortOcr();
      state.ocrState = 'idle';
      state.ocrStageKind = null;
    }
    if (state.faceState === 'running') {
      abortFace();
      state.faceState = 'idle';
      state.faceProgressPct = 0;
    }
    state.busy = false;
    state.errorMessage = null;
    state.step = 'clarity';
    render(true);
  }

  function goToCover(): void {
    processingRunId += 1;
    state.busy = false;
    state.errorMessage = null;
    state.step = 'cover';
    render(true);
    if (state.mode === 'document') {
      if (state.settings.autoOcr && state.ocrState === 'idle') {
        startOcrScan();
      } else if (state.settings.autoFace && state.faceState === 'idle') {
        startFaceScan();
      }
    } else if (state.mode === 'body' && state.settings.autoFace && state.faceState === 'idle') {
      startFaceScan();
    }
  }

  function returnToCover(): void {
    processingRunId += 1;
    state.busy = false;
    state.errorMessage = null;
    releaseCleanPhoto();
    state.step = 'cover';
    render(true);
  }

  async function loadPhotoFile(
    file: File,
    selectedMode: PhotoMode,
    runId: number,
  ): Promise<void> {
    const profile = getExportProfileForSettings(
      selectedMode,
      state.settings.exportSize,
      state.settings.exportQuality,
    );
    const working = await prepareWorkingPhoto(file, selectedMode, profile.maxEdge);
    if (runId !== processingRunId) {
      disposeWorkingPhoto(working);
      return;
    }
    const report = analyzeWorkingPhotoClarity(working, state.settings.clarityStrictness);
    state.workingPhoto = working;
    state.clarityReport = report;
    state.boxes = [];
    state.history = [];
    state.selectedBoxId = null;
    state.busy = false;
    state.step = 'clarity';
    render(true);
  }

  async function handleFileSelected(file: File | undefined): Promise<void> {
    if (!file || !state.mode || state.busy) return;

    const runId = ++processingRunId;
    const selectedMode = state.mode;

    state.busy = true;
    state.errorMessage = null;
    releaseAllPhotos();
    render(false);

    try {
      await loadPhotoFile(file, selectedMode, runId);
    } catch (err) {
      if (runId !== processingRunId) return;
      state.busy = false;
      const copy = c();
      state.errorMessage = mapPipelineError(err, copy, copy.errorGenericOpen);
      render(false);
    }
  }

  async function handleTrySample(): Promise<void> {
    if (!state.mode || state.busy) return;

    const runId = ++processingRunId;
    const selectedMode = state.mode;
    const sampleUrl =
      selectedMode === 'document' ? './samples/sample-lab.jpg' : './samples/sample-group.jpg';
    const sampleName =
      selectedMode === 'document' ? 'sample-lab.jpg' : 'sample-group.jpg';

    state.busy = true;
    state.errorMessage = null;
    releaseAllPhotos();
    render(false);

    try {
      const response = await fetch(sampleUrl, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error('Sample photo unavailable');
      }
      const blob = await response.blob();
      if (runId !== processingRunId) return;
      const file = new File([blob], sampleName, { type: 'image/jpeg' });
      await loadPhotoFile(file, selectedMode, runId);
    } catch (err) {
      if (runId !== processingRunId) return;
      state.busy = false;
      const copy = c();
      state.errorMessage = mapPipelineError(err, copy, copy.errorSampleLoad);
      render(false);
    }
  }

  async function handleExportPreview(): Promise<void> {
    if (!state.workingPhoto || state.busy) return;

    if (state.ocrState === 'running') {
      abortOcr();
      state.ocrState = 'cancelled';
      state.ocrStageKind = null;
    }
    if (state.faceState === 'running') {
      abortFace();
      state.faceState = 'cancelled';
      state.faceProgressPct = 0;
    }

    const runId = ++processingRunId;
    state.busy = true;
    state.errorMessage = null;
    releaseCleanPhoto();
    render(false);

    try {
      const profile = getExportProfileForSettings(
        state.workingPhoto.mode,
        state.settings.exportSize,
        state.settings.exportQuality,
      );
      const result = await exportRedactedPhoto(
        state.workingPhoto,
        state.boxes,
        profile.quality,
      );
      if (runId !== processingRunId) {
        revokeCleanPhoto(result);
        return;
      }
      state.cleanPhoto = result;
      state.busy = false;
      state.step = 'preview';
      render(true);
    } catch (err) {
      if (runId !== processingRunId) return;
      state.busy = false;
      const copy = c();
      state.errorMessage = mapPipelineError(err, copy, copy.errorGenericExport);
      render(false);
    }
  }

  function handleUndo(): void {
    if (state.history.length === 0 || state.busy) return;
    const previous = state.history.pop();
    if (!previous) return;
    state.boxes = previous;
    if (state.selectedBoxId && !state.boxes.some((b) => b.id === state.selectedBoxId)) {
      state.selectedBoxId = null;
    }
    editorHandle?.update(state.boxes, state.selectedBoxId);
    syncCoverControls();
    renderSuggestionsList();
    renderOcrPanel();
  }

  function handleRemoveSelected(): void {
    if (!state.selectedBoxId || state.busy) return;
    pushHistory(state.boxes);
    state.boxes = state.boxes.filter((b) => b.id !== state.selectedBoxId);
    state.selectedBoxId = null;
    editorHandle?.update(state.boxes, state.selectedBoxId);
    syncCoverControls();
    renderSuggestionsList();
    renderOcrPanel();
  }

  function handleClearAll(): void {
    if (state.boxes.length === 0 || state.busy) return;
    pushHistory(state.boxes);
    state.boxes = [];
    state.selectedBoxId = null;
    editorHandle?.update(state.boxes, state.selectedBoxId);
    syncCoverControls();
    renderSuggestionsList();
    renderOcrPanel();
  }

  function openUpdateLog(): void {
    if (logDialogRef && !logDialogRef.open) {
      logDialogRef.showModal();
    }
  }

  function makeSegmentedRow<T extends string>(
    labelText: string,
    descText: string | null,
    options: ReadonlyArray<{ value: T; label: string }>,
    current: T,
    groupName: string,
    onSelect: (val: T) => void,
  ): HTMLElement {
    const item = el('div', 'setting-item');
    const copyWrap = el('div', 'setting-copy');
    copyWrap.appendChild(el('span', 'setting-label', labelText));
    if (descText) copyWrap.appendChild(el('span', 'setting-desc', descText));
    item.appendChild(copyWrap);

    const group = el('div', 'seg-group');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', labelText);
    for (const opt of options) {
      const btn = el('button', 'seg-btn', opt.label);
      btn.type = 'button';
      btn.dataset.setting = groupName;
      btn.dataset.value = opt.value;
      btn.setAttribute('aria-pressed', opt.value === current ? 'true' : 'false');
      btn.addEventListener('click', () => onSelect(opt.value));
      group.appendChild(btn);
    }
    item.appendChild(group);
    return item;
  }

  function makeSwitchRow(
    labelText: string,
    descText: string,
    checked: boolean,
    settingName: string,
    onToggle: (next: boolean) => void,
  ): HTMLElement {
    const copy = c();
    const item = el('div', 'setting-item');
    const row = el('div', 'setting-row');
    const copyWrap = el('div', 'setting-copy');
    copyWrap.appendChild(el('span', 'setting-label', labelText));
    copyWrap.appendChild(el('span', 'setting-desc', descText));
    row.appendChild(copyWrap);

    const btn = el('button', 'switch-btn');
    btn.type = 'button';
    btn.dataset.setting = settingName;
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', checked ? 'true' : 'false');
    btn.setAttribute('aria-label', labelText);

    const track = el('span', 'switch-track');
    track.setAttribute('aria-hidden', 'true');
    track.appendChild(el('span', 'switch-thumb'));
    btn.appendChild(track);
    btn.appendChild(el('span', undefined, checked ? copy.settingsOn : copy.settingsOff));
    btn.addEventListener('click', () => onToggle(!checked));
    row.appendChild(btn);

    item.appendChild(row);
    return item;
  }

  function updateClarityIfPresent(): void {
    if (!state.workingPhoto) return;
    state.clarityReport = analyzeWorkingPhotoClarity(
      state.workingPhoto,
      state.settings.clarityStrictness,
    );
    if (state.step === 'clarity') {
      const reopenSettings = Boolean(settingsDialogRef?.open);
      render(false);
      if (reopenSettings) {
        openSettings();
      }
    }
  }

  function renderSettingsDialogBody(): void {
    const container = settingsBodyRef;
    if (!container) return;
    clear(container);

    const copy = c();

    // Appearance group
    const appearanceGroup = el('section', 'settings-group');
    appearanceGroup.appendChild(el('h3', 'settings-group-title', copy.settingsAppearanceTitle));
    appearanceGroup.appendChild(
      makeSegmentedRow<ThemePreference>(
        copy.settingsThemeLabel,
        null,
        [
          { value: 'system', label: copy.settingsThemeSystem },
          { value: 'light', label: copy.settingsThemeLight },
          { value: 'dark', label: copy.settingsThemeDark },
        ],
        state.settings.theme,
        'theme',
        (val) => {
          state.settings.theme = val;
          applyTheme();
          renderSettingsDialogBody();
        },
      ),
    );
    container.appendChild(appearanceGroup);

    // Automatic checks group
    const autoGroup = el('section', 'settings-group');
    autoGroup.appendChild(el('h3', 'settings-group-title', copy.settingsAutoTitle));
    autoGroup.appendChild(
      makeSwitchRow(
        copy.settingsAutoOcrLabel,
        copy.settingsAutoOcrDesc,
        state.settings.autoOcr,
        'autoOcr',
        (next) => {
          state.settings.autoOcr = next;
          renderSettingsDialogBody();
        },
      ),
    );
    autoGroup.appendChild(
      makeSwitchRow(
        copy.settingsAutoFaceLabel,
        copy.settingsAutoFaceDesc,
        state.settings.autoFace,
        'autoFace',
        (next) => {
          state.settings.autoFace = next;
          renderSettingsDialogBody();
        },
      ),
    );
    container.appendChild(autoGroup);

    // Advanced settings collapsible
    const adv = document.createElement('details');
    adv.className = 'advanced-settings';
    adv.open = advancedSettingsOpen;
    adv.addEventListener('toggle', () => {
      advancedSettingsOpen = adv.open;
    });

    const advSummary = el('summary', 'advanced-settings-summary');
    const summaryLabel = el('span', 'advanced-summary-label');
    summaryLabel.appendChild(iconSliders(17));
    summaryLabel.appendChild(el('span', undefined, copy.settingsAdvancedSummary));
    advSummary.appendChild(summaryLabel);
    adv.appendChild(advSummary);

    const advContent = el('div', 'advanced-settings-content');
    advContent.appendChild(
      makeSegmentedRow<FaceScanDepth>(
        copy.settingsFaceDepthLabel,
        copy.settingsFaceDepthDesc,
        [
          { value: 'fast', label: copy.settingsDepthFast },
          { value: 'balanced', label: copy.settingsDepthBalanced },
          { value: 'thorough', label: copy.settingsDepthThorough },
        ],
        state.settings.faceScanDepth,
        'faceScanDepth',
        (val) => {
          if (state.settings.faceScanDepth !== val) {
            state.settings.faceScanDepth = val;
            faceSettingsDirty = true;
          }
          renderSettingsDialogBody();
        },
      ),
    );

    advContent.appendChild(
      makeSegmentedRow<FaceSensitivity>(
        copy.settingsFaceSensLabel,
        copy.settingsFaceSensDesc,
        [
          { value: 'standard', label: copy.settingsSensStandard },
          { value: 'high_recall', label: copy.settingsSensHighRecall },
          { value: 'low_fp', label: copy.settingsSensLowFp },
        ],
        state.settings.faceSensitivity,
        'faceSensitivity',
        (val) => {
          if (state.settings.faceSensitivity !== val) {
            state.settings.faceSensitivity = val;
            faceSettingsDirty = true;
          }
          renderSettingsDialogBody();
        },
      ),
    );

    advContent.appendChild(
      makeSegmentedRow<ClarityStrictness>(
        copy.settingsClarityLabel,
        copy.settingsClarityDesc,
        [
          { value: 'lenient', label: copy.settingsClarityLenient },
          { value: 'standard', label: copy.settingsClarityStandard },
          { value: 'strict', label: copy.settingsClarityStrict },
        ],
        state.settings.clarityStrictness,
        'clarityStrictness',
        (val) => {
          if (state.settings.clarityStrictness !== val) {
            state.settings.clarityStrictness = val;
            updateClarityIfPresent();
          }
          renderSettingsDialogBody();
        },
      ),
    );

    advContent.appendChild(
      makeSegmentedRow<ExportSizePreset>(
        copy.settingsExportSizeLabel,
        copy.settingsExportSizeDesc,
        [
          { value: 'standard', label: copy.settingsSizeStandard },
          { value: 'compact', label: copy.settingsSizeCompact },
        ],
        state.settings.exportSize,
        'exportSize',
        (val) => {
          state.settings.exportSize = val;
          renderSettingsDialogBody();
        },
      ),
    );

    advContent.appendChild(
      makeSegmentedRow<ExportQualityPreset>(
        copy.settingsExportQualityLabel,
        copy.settingsExportQualityDesc,
        [
          { value: 'standard', label: copy.settingsQualityStandard },
          { value: 'high', label: copy.settingsQualityHigh },
        ],
        state.settings.exportQuality,
        'exportQuality',
        (val) => {
          state.settings.exportQuality = val;
          renderSettingsDialogBody();
        },
      ),
    );

    advContent.appendChild(
      makeSwitchRow(
        copy.settingsAlwaysDetailsLabel,
        copy.settingsAlwaysDetailsDesc,
        state.settings.alwaysShowClarityDetails,
        'alwaysShowClarityDetails',
        (next) => {
          state.settings.alwaysShowClarityDetails = next;
          if (state.step === 'clarity') {
            const det = root.querySelector('details.clarity-details');
            if (det instanceof HTMLDetailsElement) det.open = next;
          }
          renderSettingsDialogBody();
        },
      ),
    );

    adv.appendChild(advContent);
    container.appendChild(adv);

    const note = el('div', 'settings-session-note');
    note.appendChild(iconLock(16));
    note.appendChild(el('p', undefined, copy.settingsSessionNote));
    container.appendChild(note);

    const resetBtn = el('button', 'btn btn-text', copy.settingsResetBtn);
    resetBtn.type = 'button';
    resetBtn.dataset.action = 'reset-settings';
    resetBtn.addEventListener('click', () => {
      const prevDepth = state.settings.faceScanDepth;
      const prevSens = state.settings.faceSensitivity;
      const prevClarity = state.settings.clarityStrictness;
      state.settings = createDefaultSettings();
      applyTheme();
      if (state.settings.faceScanDepth !== prevDepth || state.settings.faceSensitivity !== prevSens) {
        faceSettingsDirty = true;
      }
      if (state.settings.clarityStrictness !== prevClarity) {
        updateClarityIfPresent();
      }
      if (state.step === 'clarity') {
        const det = root.querySelector('details.clarity-details');
        if (det instanceof HTMLDetailsElement) det.open = false;
      }
      renderSettingsDialogBody();
    });

    const actions = el('div', 'settings-actions');
    actions.appendChild(resetBtn);
    container.appendChild(actions);
  }

  function openSettings(): void {
    if (!settingsDialogRef) return;
    renderSettingsDialogBody();
    if (!settingsDialogRef.open) {
      settingsDialogRef.showModal();
    }
  }

  function buildSettingsDialog(): HTMLDialogElement {
    const copy = c();
    const dialog = document.createElement('dialog');
    dialog.className = 'settings-dialog';
    dialog.setAttribute('aria-labelledby', 'settings-dialog-title');

    const head = el('div', 'log-header');
    const title = el('h2', 'log-title', copy.settingsTitle);
    title.id = 'settings-dialog-title';
    head.appendChild(title);
    head.appendChild(el('span', 'log-ver-tag', `ver. ${APP_VERSION}`));
    dialog.appendChild(head);

    settingsBodyRef = el('div', 'settings-body');
    dialog.appendChild(settingsBodyRef);
    renderSettingsDialogBody();

    const closeBtn = el('button', 'btn btn-secondary', copy.close);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dialog.close());
    dialog.appendChild(closeBtn);

    dialog.addEventListener('close', () => {
      if (
        faceSettingsDirty &&
        state.step === 'cover' &&
        state.workingPhoto &&
        state.settings.autoFace &&
        state.ocrState !== 'running'
      ) {
        faceSettingsDirty = false;
        startFaceScan();
      } else {
        faceSettingsDirty = false;
      }
    });

    dialog.addEventListener('click', (ev) => {
      if (ev.target === dialog) {
        dialog.close();
      }
    });

    return dialog;
  }

  function buildUpdateLogDialog(): HTMLDialogElement {
    const copy = c();
    const dialog = document.createElement('dialog');
    dialog.className = 'log-dialog';
    dialog.setAttribute('aria-labelledby', 'log-dialog-title');

    const head = el('div', 'log-header');
    const title = el('h2', 'log-title', copy.updateLogTitle);
    title.id = 'log-dialog-title';
    head.appendChild(title);
    head.appendChild(el('span', 'log-ver-tag', `ver. ${APP_VERSION}`));
    dialog.appendChild(head);

    const list = el('div', 'log-list');
    for (const entry of UPDATE_LOG) {
      const section = el('section', 'log-entry');
      const entryHead = el('div', 'log-entry-head');
      entryHead.appendChild(el('span', 'log-ver-tag', `ver. ${entry.version}`));
      entryHead.appendChild(el('h3', 'log-entry-title', entry.title));
      section.appendChild(entryHead);

      const bullets = el('ul', 'log-bullets');
      for (const item of entry.items) {
        bullets.appendChild(el('li', undefined, item));
      }
      section.appendChild(bullets);
      list.appendChild(section);
    }
    dialog.appendChild(list);

    const closeBtn = el('button', 'btn btn-secondary', copy.close);
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dialog.close());
    dialog.appendChild(closeBtn);

    dialog.addEventListener('click', (ev) => {
      if (ev.target === dialog) {
        dialog.close();
      }
    });

    return dialog;
  }

  function buildTopbar(): HTMLElement {
    const copy = c();
    const header = el('header', 'topbar');
    const left = el('div', 'topbar-left');

    if (state.step === 'language') {
      const brand = el('div', 'brand');
      const mark = el('span', 'brand-mark');
      mark.appendChild(iconBrandMark(18));
      brand.appendChild(mark);
      brand.appendChild(el('span', undefined, 'Hide'));
      left.appendChild(brand);

      const verBtn = el('button', 'ver-btn', `ver. ${APP_VERSION}`);
      verBtn.type = 'button';
      verBtn.setAttribute('aria-label', copy.versionAria(APP_VERSION));
      verBtn.addEventListener('click', openUpdateLog);
      left.appendChild(verBtn);
    } else {
      const backBtn = el('button', 'back-btn');
      backBtn.type = 'button';
      backBtn.appendChild(iconBack(20));
      backBtn.appendChild(el('span', undefined, copy.back));
      backBtn.addEventListener('click', () => {
        if (state.step === 'preview' && state.workingPhoto) {
          returnToCover();
        } else if (state.step === 'cover' && state.clarityReport) {
          returnToClarity();
        } else if ((state.step === 'clarity' || state.step === 'cover') && state.mode) {
          goToCapture(state.mode);
        } else if (state.step === 'capture') {
          resetToMode();
        } else {
          goToLanguage();
        }
      });
      left.appendChild(backBtn);
    }

    const right = el('div', 'topbar-right');
    if (state.step !== 'language') {
      const switchBtn = el('button', 'lang-switch-btn');
      switchBtn.type = 'button';
      switchBtn.setAttribute('aria-label', copy.switchLangAria);
      switchBtn.appendChild(iconGlobe(15));
      switchBtn.appendChild(el('span', undefined, copy.switchLangLabel));
      switchBtn.addEventListener('click', toggleLanguageInPlace);
      right.appendChild(switchBtn);
    }

    const stepMap: Record<StepId, number> = {
      language: 1,
      mode: 2,
      capture: 3,
      clarity: 4,
      cover: 5,
      preview: 6,
    };
    const stepNum = stepMap[state.step];
    const stepLabelStr = copy.stepLabel(stepNum, TOTAL_STEPS);
    const stepText = el('span', 'step-label', stepLabelStr);
    stepText.setAttribute('aria-label', stepLabelStr);
    right.appendChild(stepText);

    const settingsBtn = el('button', 'settings-btn');
    settingsBtn.type = 'button';
    settingsBtn.setAttribute('aria-label', copy.settingsAria);
    settingsBtn.appendChild(iconSettings(18));
    settingsBtn.addEventListener('click', openSettings);
    right.appendChild(settingsBtn);

    header.appendChild(left);
    header.appendChild(right);
    return header;
  }

  function buildBilingualUrgentStrip(): HTMLElement {
    const banner = el('div', 'urgent-strip');
    banner.setAttribute('role', 'note');
    banner.appendChild(iconMedicalCross(18));

    const lines = el('div', 'urgent-strip-lines');
    const enLine = el('p');
    enLine.appendChild(el('strong', undefined, EN_COPY.urgentStrong));
    enLine.appendChild(document.createTextNode(EN_COPY.urgentBody));

    const filLine = el('p');
    filLine.appendChild(el('strong', undefined, FIL_COPY.urgentStrong));
    filLine.appendChild(document.createTextNode(FIL_COPY.urgentBody));

    lines.appendChild(enLine);
    lines.appendChild(filLine);
    banner.appendChild(lines);
    return banner;
  }

  function buildUrgentStrip(): HTMLElement {
    const copy = c();
    const banner = el('div', 'urgent-strip');
    banner.setAttribute('role', 'note');
    banner.appendChild(iconMedicalCross(18));

    const text = el('p');
    text.appendChild(el('strong', undefined, copy.urgentStrong));
    text.appendChild(document.createTextNode(copy.urgentBody));
    banner.appendChild(text);
    return banner;
  }

  function buildLanguageScreen(): HTMLElement {
    const main = el('main', 'main');

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', 'Choose your language');
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(
      el(
        'p',
        'screen-subtitle',
        'Pumili ng wika · Check a photo before sending it to a doctor.',
      ),
    );
    main.appendChild(header);

    const list = el('div', 'mode-list');

    const makeLangCard = (
      lang: Language,
      badge: string,
      titleText: string,
      descText: string,
    ): HTMLButtonElement => {
      const btn = el('button', 'mode-card');
      btn.type = 'button';
      btn.dataset.lang = lang;

      btn.appendChild(el('span', 'lang-badge', badge));

      const copyWrap = el('span', 'mode-copy');
      copyWrap.appendChild(el('span', 'mode-title', titleText));
      copyWrap.appendChild(el('span', 'mode-desc', descText));

      const chevron = el('span', 'mode-chevron');
      chevron.appendChild(iconChevronRight(20));

      btn.appendChild(copyWrap);
      btn.appendChild(chevron);
      btn.addEventListener('click', () => selectLanguage(lang));
      return btn;
    };

    list.appendChild(makeLangCard('en', 'EN', 'English', 'Continue in English'));
    list.appendChild(
      makeLangCard('fil', 'FIL', 'Filipino', 'Magpatuloy sa Tagalog / Filipino'),
    );
    main.appendChild(list);

    const note = el('div', 'privacy-note');
    note.appendChild(iconLock(18));
    note.appendChild(
      el(
        'p',
        undefined,
        'On your phone only — nothing is uploaded or saved. Sa cellphone mo lang sinusuri.',
      ),
    );
    main.appendChild(note);

    return main;
  }

  function buildModeScreen(): HTMLElement {
    const copy = c();
    const main = el('main', 'main');

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', copy.modeTitle);
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(el('p', 'screen-subtitle', copy.modeSubtitle));
    main.appendChild(header);

    const list = el('div', 'mode-list');
    list.appendChild(
      buildModeCard('body', copy.modeBodyTitle, copy.modeBodyDesc, iconBodyPhoto(26)),
    );
    list.appendChild(
      buildModeCard('document', copy.modeDocTitle, copy.modeDocDesc, iconDocument(26)),
    );
    main.appendChild(list);

    main.appendChild(el('p', 'mode-sample-hint', copy.modeSampleHint));

    const note = el('div', 'privacy-note');
    note.appendChild(iconLock(18));
    note.appendChild(el('p', undefined, copy.privacyFootnote));
    main.appendChild(note);

    return main;
  }

  function buildModeCard(
    mode: PhotoMode,
    title: string,
    description: string,
    icon: SVGSVGElement,
  ): HTMLButtonElement {
    const btn = el('button', 'mode-card');
    btn.type = 'button';
    btn.dataset.mode = mode;

    const iconWrap = el('span', 'mode-icon');
    iconWrap.appendChild(icon);

    const copyWrap = el('span', 'mode-copy');
    copyWrap.appendChild(el('span', 'mode-title', title));
    copyWrap.appendChild(el('span', 'mode-desc', description));

    const chevron = el('span', 'mode-chevron');
    chevron.appendChild(iconChevronRight(20));

    btn.appendChild(iconWrap);
    btn.appendChild(copyWrap);
    btn.appendChild(chevron);
    btn.addEventListener('click', () => goToCapture(mode));
    return btn;
  }

  function buildFileButton(
    id: string,
    labelText: string,
    className: string,
    icon: SVGSVGElement,
    captureEnv: boolean,
  ): HTMLLabelElement {
    const label = el('label', `btn file-trigger ${className}`);
    label.setAttribute('for', id);
    if (state.busy) {
      label.setAttribute('aria-disabled', 'true');
    }

    label.appendChild(icon);
    label.appendChild(el('span', undefined, labelText));

    const input = document.createElement('input');
    input.id = id;
    input.type = 'file';
    input.accept = 'image/*';
    if (captureEnv) {
      input.setAttribute('capture', 'environment');
    }
    input.disabled = state.busy;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      void handleFileSelected(file);
    });

    label.appendChild(input);
    return label;
  }

  function buildCaptureScreen(): HTMLElement {
    const copy = c();
    const mode = state.mode ?? 'body';
    const main = el('main', 'main');

    const chip = el('span', 'mode-chip');
    chip.appendChild(mode === 'body' ? iconBodyPhoto(16) : iconDocument(16));
    chip.appendChild(el('span', undefined, copy.modeLabels[mode]));
    main.appendChild(chip);

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', copy.captureTitle);
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(el('p', 'screen-subtitle', copy.captureSubtitle));
    main.appendChild(header);

    const tip = el('div', 'tip-card');
    tip.appendChild(iconInfo(20));
    tip.appendChild(el('p', undefined, copy.captureTips[mode]));
    main.appendChild(tip);

    if (state.errorMessage) {
      const errBox = el('div', 'error-banner');
      errBox.setAttribute('role', 'alert');
      errBox.appendChild(iconAlertTriangle(20));
      errBox.appendChild(el('p', undefined, state.errorMessage));
      main.appendChild(errBox);
    }

    if (state.busy) {
      const status = el('div', 'status-card');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');

      const row = el('div', 'status-row');
      row.appendChild(el('span', 'spinner'));
      row.appendChild(el('span', undefined, copy.preparingPhoto));
      status.appendChild(row);

      const track = el('div', 'progress-track');
      track.appendChild(el('div', 'progress-bar'));
      status.appendChild(track);
      main.appendChild(status);
    }

    const actions = el('div', 'action-stack');
    actions.appendChild(
      buildFileButton('camera-input', copy.takePhotoBtn, 'btn-primary', iconCamera(22), true),
    );
    actions.appendChild(
      buildFileButton(
        'gallery-input',
        copy.choosePhotoBtn,
        'btn-secondary',
        iconGallery(22),
        false,
      ),
    );
    main.appendChild(actions);

    const sampleCard = el('div', 'sample-card');
    const sampleHead = el('div', 'sample-card-head');
    sampleHead.appendChild(el('span', 'sample-kicker', copy.trySampleKicker));
    sampleHead.appendChild(el('span', 'sample-tag', copy.trySampleTag));
    sampleCard.appendChild(sampleHead);

    const sampleBtn = el('button', 'btn btn-soft sample-btn');
    sampleBtn.type = 'button';
    sampleBtn.dataset.action = 'try-sample';
    sampleBtn.disabled = state.busy;
    sampleBtn.appendChild(mode === 'document' ? iconDocument(18) : iconBodyPhoto(18));
    sampleBtn.appendChild(el('span', undefined, copy.trySampleBtn[mode]));
    sampleBtn.addEventListener('click', () => {
      void handleTrySample();
    });
    sampleCard.appendChild(sampleBtn);
    sampleCard.appendChild(el('p', 'sample-note', copy.trySampleNote));
    main.appendChild(sampleCard);

    return main;
  }

  function getIssueIcon(issue: ClarityIssueKind): SVGSVGElement {
    switch (issue) {
      case 'too_dark':
        return iconMoon(18);
      case 'too_bright':
        return iconSun(18);
      case 'blurry':
        return iconBlur(18);
    }
  }

  function buildClarityScreen(): { main: HTMLElement; footer: HTMLElement } {
    const copy = c();
    const working = state.workingPhoto;
    const report = state.clarityReport;
    const mode = state.mode ?? 'body';
    const main = el('main', 'main main-cover');

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', copy.clarityTitle);
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(el('p', 'screen-subtitle', copy.claritySubtitle(mode)));
    main.appendChild(header);

    if (working) {
      const frame = el('div', 'clarity-thumb-frame');
      const thumb = document.createElement('canvas');
      thumb.className = 'clarity-thumb';
      thumb.setAttribute('role', 'img');
      thumb.setAttribute('aria-label', copy.modeLabels[mode]);
      const maxEdge = 640;
      const longest = Math.max(working.width, working.height);
      const scale = longest > maxEdge ? maxEdge / longest : 1;
      thumb.width = Math.max(1, Math.round(working.width * scale));
      thumb.height = Math.max(1, Math.round(working.height * scale));
      const tctx = thumb.getContext('2d');
      if (tctx) {
        tctx.drawImage(working.canvas, 0, 0, thumb.width, thumb.height);
      }
      frame.appendChild(thumb);
      main.appendChild(frame);
    }

    const footer = el('footer', 'bottom-bar');

    if (report && report.passed) {
      const banner = el('div', 'clarity-banner clarity-banner-ok');
      banner.setAttribute('role', 'status');
      const head = el('div', 'clarity-banner-head');
      head.appendChild(iconCheckCircle(22));
      const copyWrap = el('div');
      copyWrap.appendChild(el('p', 'clarity-banner-title', copy.clarityOkTitle));
      copyWrap.appendChild(el('p', 'clarity-banner-sub', copy.clarityOkSub));
      head.appendChild(copyWrap);
      banner.appendChild(head);
      main.appendChild(banner);

      const continueBtn = el('button', 'btn btn-primary');
      continueBtn.type = 'button';
      continueBtn.appendChild(el('span', undefined, copy.clarityContinueBtn));
      continueBtn.appendChild(iconArrowRight(20));
      continueBtn.addEventListener('click', goToCover);
      footer.appendChild(continueBtn);

      const retakeBtn = el('button', 'btn btn-secondary');
      retakeBtn.type = 'button';
      retakeBtn.appendChild(iconRefresh(20));
      retakeBtn.appendChild(el('span', undefined, copy.clarityRetakeBtn));
      retakeBtn.addEventListener('click', () => goToCapture(mode));
      footer.appendChild(retakeBtn);
    } else if (report) {
      const banner = el('div', 'clarity-banner clarity-banner-warn');
      banner.setAttribute('role', 'status');
      const head = el('div', 'clarity-banner-head');
      head.appendChild(iconAlertTriangle(22));
      const copyWrap = el('div');
      copyWrap.appendChild(el('p', 'clarity-banner-title', copy.clarityWarnTitle));
      copyWrap.appendChild(el('p', 'clarity-banner-sub', copy.clarityWarnSub));
      head.appendChild(copyWrap);
      banner.appendChild(head);

      const chipList = el('div', 'clarity-issue-list');
      for (const issue of report.issues) {
        const chip = el('span', 'clarity-issue-chip');
        chip.appendChild(getIssueIcon(issue));
        chip.appendChild(el('span', undefined, getClarityIssueLabel(issue, state.lang)));
        chipList.appendChild(chip);
      }
      banner.appendChild(chipList);
      main.appendChild(banner);

      if (report.primaryIssue) {
        const tipBox = el('div', 'clarity-tip-box');
        tipBox.appendChild(el('span', 'clarity-tip-label', copy.clarityTipLabel));
        tipBox.appendChild(
          el('p', 'clarity-tip-text', getClarityTip(mode, report.primaryIssue, state.lang)),
        );
        main.appendChild(tipBox);
      }

      const retakeBtn = el('button', 'btn btn-primary');
      retakeBtn.type = 'button';
      retakeBtn.appendChild(iconRefresh(20));
      retakeBtn.appendChild(el('span', undefined, copy.clarityRetakeBtn));
      retakeBtn.addEventListener('click', () => goToCapture(mode));
      footer.appendChild(retakeBtn);

      const useAnywayBtn = el('button', 'btn btn-secondary');
      useAnywayBtn.type = 'button';
      useAnywayBtn.appendChild(el('span', undefined, copy.clarityUseAnywayBtn));
      useAnywayBtn.appendChild(iconArrowRight(20));
      useAnywayBtn.addEventListener('click', goToCover);
      footer.appendChild(useAnywayBtn);
    }

    if (report) {
      const m = report.metrics;
      const details = document.createElement('details');
      details.className = 'clarity-details';
      details.open = state.settings.alwaysShowClarityDetails;

      const summary = el('summary', 'clarity-details-summary', copy.clarityDetailsSummary);
      details.appendChild(summary);

      const grid = document.createElement('dl');
      grid.className = 'clarity-metrics-grid';

      const addRow = (label: string, value: string): void => {
        grid.appendChild(el('dt', undefined, label));
        grid.appendChild(el('dd', undefined, value));
      };

      addRow(
        copy.clarityMetricSharpness,
        copy.clarityMetricSharpnessValue(m.sharpnessScore, m.minSharpnessTarget),
      );
      addRow(copy.clarityMetricBrightness, `${Math.round(m.meanLuma)} / 255`);
      addRow(copy.clarityMetricContrast, `${Math.round(m.dynamicRange)}`);
      addRow(
        copy.clarityMetricDarkGlare,
        copy.clarityMetricDarkGlareValue(
          Math.round(m.darkRatio * 100),
          Math.round(m.brightRatio * 100),
        ),
      );

      details.appendChild(grid);
      main.appendChild(details);
    }

    return { main, footer };
  }

  function buildCoverScreen(): { main: HTMLElement; footer: HTMLElement } {
    const copy = c();
    const working = state.workingPhoto;
    const main = el('main', 'main main-cover');

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', copy.coverTitle);
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(el('p', 'screen-subtitle', copy.coverSubtitle));
    main.appendChild(header);

    if (state.errorMessage) {
      const errBox = el('div', 'error-banner');
      errBox.setAttribute('role', 'alert');
      errBox.appendChild(iconAlertTriangle(20));
      errBox.appendChild(el('p', undefined, state.errorMessage));
      main.appendChild(errBox);
    }

    if (working) {
      editorHandle = createRedactionCanvas({
        working,
        boxes: state.boxes,
        selectedId: state.selectedBoxId,
        ariaLabel: copy.canvasAriaLabel,
        onCommitBoxes: (nextBoxes, nextSelectedId) => {
          pushHistory(state.boxes);
          state.boxes = nextBoxes;
          state.selectedBoxId = nextSelectedId;
          syncCoverControls();
          renderSuggestionsList();
          renderOcrPanel();
        },
        onSelectChange: (nextSelectedId) => {
          state.selectedBoxId = nextSelectedId;
          syncCoverControls();
        },
        onToggleBox: (boxId) => {
          toggleBoxActive(boxId);
        },
      });
      main.appendChild(editorHandle.element);
    }

    ocrContainerRef = el('div');
    main.appendChild(ocrContainerRef);
    renderOcrPanel();

    const statusRow = el('div', 'cover-status-row');
    statusRow.setAttribute('role', 'status');
    statusRow.setAttribute('aria-live', 'polite');

    const statusLabel = el('span', 'cover-status-label');
    statusLabel.appendChild(iconCoverBox(18));
    coverCountText = el('span');
    statusLabel.appendChild(coverCountText);

    coverHintText = el('span', 'cover-status-hint');
    statusRow.appendChild(statusLabel);
    statusRow.appendChild(coverHintText);
    main.appendChild(statusRow);

    const toolbar = el('div', 'cover-toolbar');

    undoBtnRef = el('button', 'tool-btn');
    undoBtnRef.type = 'button';
    undoBtnRef.appendChild(iconUndo(18));
    undoBtnRef.appendChild(el('span', undefined, copy.undoBtn));
    undoBtnRef.addEventListener('click', handleUndo);

    removeBtnRef = el('button', 'tool-btn tool-btn-danger');
    removeBtnRef.type = 'button';
    removeBtnRef.appendChild(iconTrash(18));
    removeBtnRef.appendChild(el('span', undefined, copy.removeCoverBtn));
    removeBtnRef.addEventListener('click', handleRemoveSelected);

    clearBtnRef = el('button', 'tool-btn tool-btn-danger');
    clearBtnRef.type = 'button';
    clearBtnRef.appendChild(iconXCircle(18));
    clearBtnRef.appendChild(el('span', undefined, copy.clearAllBtn));
    clearBtnRef.addEventListener('click', handleClearAll);

    toolbar.appendChild(undoBtnRef);
    toolbar.appendChild(removeBtnRef);
    toolbar.appendChild(clearBtnRef);
    main.appendChild(toolbar);

    suggestionsContainerRef = el('div');
    main.appendChild(suggestionsContainerRef);
    renderSuggestionsList();

    syncCoverControls();

    const footer = el('footer', 'bottom-bar');
    const nextBtn = el('button', 'btn btn-primary');
    nextBtn.type = 'button';
    nextBtn.disabled = state.busy || !working;
    if (state.busy) {
      nextBtn.appendChild(el('span', 'spinner'));
      nextBtn.appendChild(el('span', undefined, copy.creatingCleanCopy));
    } else {
      nextBtn.appendChild(el('span', undefined, copy.previewBtn));
      nextBtn.appendChild(iconArrowRight(20));
    }
    nextBtn.addEventListener('click', () => {
      void handleExportPreview();
    });
    footer.appendChild(nextBtn);

    return { main, footer };
  }

  function buildPreviewScreen(): { main: HTMLElement; footer: HTMLElement } {
    const copy = c();
    const photo = state.cleanPhoto;
    const main = el('main', 'main');

    const header = el('div', 'screen-header');
    const title = el('h1', 'screen-title', copy.previewTitle);
    title.tabIndex = -1;
    header.appendChild(title);
    header.appendChild(el('p', 'screen-subtitle', copy.previewSubtitle));
    main.appendChild(header);

    if (photo) {
      const frame = el('div', 'preview-frame');
      const img = document.createElement('img');
      img.className = 'preview-image';
      img.src = photo.objectUrl;
      img.alt = copy.previewImgAlt(photo.mode);
      img.width = photo.width;
      img.height = photo.height;
      frame.appendChild(img);
      main.appendChild(frame);

      const meta = el('div', 'meta-card');
      meta.appendChild(iconCheckCircle(20));
      const metaCopy = el('div', 'meta-copy');
      const metaTitleText =
        photo.redactionCount > 0
          ? copy.previewMetaCoveredAndRemoved(photo.redactionCount)
          : copy.previewMetaRemovedOnly;
      metaCopy.appendChild(el('p', 'meta-title', metaTitleText));
      metaCopy.appendChild(
        el(
          'p',
          'meta-detail',
          `${photo.width} × ${photo.height} px · ${formatKilobytes(photo.sizeBytes)} · ${photo.exportFilename}`,
        ),
      );
      meta.appendChild(metaCopy);
      main.appendChild(meta);
    }

    const caution = el('div', 'caution-box');
    caution.setAttribute('role', 'note');
    caution.appendChild(iconAlertTriangle(20));
    const cautionCopy = el('div');
    cautionCopy.appendChild(el('p', 'caution-title', copy.previewCautionTitle));
    cautionCopy.appendChild(el('p', 'caution-sub', copy.previewCautionSub));
    caution.appendChild(cautionCopy);
    main.appendChild(caution);

    const feedback = el('p', 'feedback-line');
    feedback.setAttribute('role', 'status');
    feedback.setAttribute('aria-live', 'polite');
    if (state.actionFeedback) {
      feedback.appendChild(iconCheckCircle(18));
      feedback.appendChild(el('span', undefined, state.actionFeedback));
    }
    main.appendChild(feedback);

    const footer = el('footer', 'bottom-bar');
    if (photo) {
      const shareSupported = canShareCleanPhoto(photo);

      if (shareSupported) {
        const shareBtn = el('button', 'btn btn-primary');
        shareBtn.type = 'button';
        shareBtn.appendChild(iconShare(20));
        shareBtn.appendChild(el('span', undefined, copy.sharePhotoBtn));
        shareBtn.addEventListener('click', () => {
          void (async () => {
            const outcome = await shareCleanPhoto(photo);
            if (outcome === 'shared') {
              state.actionFeedback = c().feedbackShared;
              render(false);
            } else if (outcome === 'unsupported') {
              saveCleanPhoto(photo);
              state.actionFeedback = c().feedbackShareFallback(photo.exportFilename);
              render(false);
            }
          })();
        });
        footer.appendChild(shareBtn);
      }

      const saveBtn = el(
        'button',
        shareSupported ? 'btn btn-secondary' : 'btn btn-primary',
      );
      saveBtn.type = 'button';
      saveBtn.appendChild(iconDownload(20));
      saveBtn.appendChild(el('span', undefined, copy.savePhotoBtn));
      saveBtn.addEventListener('click', () => {
        saveCleanPhoto(photo);
        state.actionFeedback = c().feedbackSaved(photo.exportFilename);
        render(false);
      });
      footer.appendChild(saveBtn);
    }

    const anotherBtn = el('button', 'btn btn-text', copy.checkAnotherBtn);
    anotherBtn.type = 'button';
    anotherBtn.addEventListener('click', resetToMode);
    footer.appendChild(anotherBtn);

    return { main, footer };
  }

  function render(moveFocus: boolean): void {
    destroyEditor();
    logDialogRef = null;
    settingsDialogRef = null;
    settingsBodyRef = null;
    clear(root);

    const shell = el('div', 'shell');
    shell.appendChild(buildTopbar());

    if (state.step === 'language') {
      shell.appendChild(buildBilingualUrgentStrip());
    } else if (state.step === 'mode' || state.step === 'capture') {
      shell.appendChild(buildUrgentStrip());
    }

    if (state.step === 'language') {
      shell.appendChild(buildLanguageScreen());
      logDialogRef = buildUpdateLogDialog();
      shell.appendChild(logDialogRef);
    } else if (state.step === 'mode') {
      shell.appendChild(buildModeScreen());
    } else if (state.step === 'capture') {
      shell.appendChild(buildCaptureScreen());
    } else if (state.step === 'clarity') {
      const { main, footer } = buildClarityScreen();
      shell.appendChild(main);
      shell.appendChild(footer);
    } else if (state.step === 'cover') {
      const { main, footer } = buildCoverScreen();
      shell.appendChild(main);
      shell.appendChild(footer);
    } else {
      const { main, footer } = buildPreviewScreen();
      shell.appendChild(main);
      shell.appendChild(footer);
    }

    settingsDialogRef = buildSettingsDialog();
    shell.appendChild(settingsDialogRef);

    root.appendChild(shell);

    if (moveFocus) {
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo(0, 0);
      }
      const heading = shell.querySelector('h1');
      if (heading instanceof HTMLElement) {
        heading.focus({ preventScroll: true });
      }
    }
  }

  applyDocumentLang();
  applyTheme();
  render(false);

  return {
    destroy: () => {
      processingRunId += 1;
      colorSchemeMedia?.removeEventListener('change', onSystemThemeChange);
      releaseAllPhotos();
      clear(root);
    },
  };
}
