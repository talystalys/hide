import { clampUnit, createBoxId } from './redaction';
import type { NormalizedRect, OcrBBox, OcrLine, OcrWord, PiiKind, RedactionBox } from '../types';

export const PII_KIND_LABELS: Record<PiiKind, string> = {
  phone: 'Phone number',
  email: 'Email address',
  id_number: 'ID number',
  name: 'Name',
  address: 'Address',
  birth_date: 'Birth date',
};

const PAD_X_PX = 6;
const PAD_Y_PX = 5;
const MAX_OCR_LINES = 500;
const MAX_LINE_CHARS = 512;

interface LineLayout {
  line: OcrLine;
  words: OcrWord[];
  joined: string;
  spans: Array<{ start: number; end: number }>;
}

interface CandidateMatch {
  kind: PiiKind;
  bbox: OcrBBox;
}

function buildLineLayout(line: OcrLine): LineLayout {
  const words = line.words.filter((w) => w.text.trim().length > 0);
  const spans: Array<{ start: number; end: number }> = [];
  const parts: string[] = [];
  let cursor = 0;

  for (let i = 0; i < words.length; i += 1) {
    const text = (words[i]?.text ?? '').trim();
    if (i > 0) cursor += 1;
    if (cursor >= MAX_LINE_CHARS) break;
    const start = cursor;
    const end = start + text.length;
    spans.push({ start, end });
    parts.push(text);
    cursor = end;
  }

  return {
    line,
    words,
    joined: parts.join(' '),
    spans,
  };
}

function unionBBox(boxes: readonly OcrBBox[]): OcrBBox | null {
  if (boxes.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    if (b.x0 < x0) x0 = b.x0;
    if (b.y0 < y0) y0 = b.y0;
    if (b.x1 > x1) x1 = b.x1;
    if (b.y1 > y1) y1 = b.y1;
  }
  if (!Number.isFinite(x0) || x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1 };
}

function bboxForCharRange(
  layout: LineLayout,
  charStart: number,
  charEnd: number,
): OcrBBox | null {
  const matching: OcrBBox[] = [];
  for (let i = 0; i < layout.spans.length; i += 1) {
    const sp = layout.spans[i];
    const word = layout.words[i];
    if (!sp || !word) continue;
    if (sp.end > charStart && sp.start < charEnd) {
      matching.push(word.bbox);
    }
  }
  if (matching.length > 0) {
    return unionBBox(matching);
  }
  return null;
}

function wordIndexAtChar(layout: LineLayout, charPos: number): number {
  for (let i = 0; i < layout.spans.length; i += 1) {
    const sp = layout.spans[i];
    if (!sp) continue;
    if (sp.end > charPos) return i;
  }
  return layout.words.length;
}

function toPaddedNormalizedRect(
  bbox: OcrBBox,
  imageWidth: number,
  imageHeight: number,
): NormalizedRect {
  const x0 = clampUnit((bbox.x0 - PAD_X_PX) / Math.max(1, imageWidth));
  const y0 = clampUnit((bbox.y0 - PAD_Y_PX) / Math.max(1, imageHeight));
  const x1 = clampUnit((bbox.x1 + PAD_X_PX) / Math.max(1, imageWidth));
  const y1 = clampUnit((bbox.y1 + PAD_Y_PX) / Math.max(1, imageHeight));
  return {
    x: x0,
    y: y0,
    width: Math.max(0.01, x1 - x0),
    height: Math.max(0.01, y1 - y0),
  };
}

// Standalone patterns (order matters: specific IDs / phones / emails)
const PHONE_PATTERNS: readonly RegExp[] = [
  // +63 9XX XXX XXXX or +639XXXXXXXXX or 639XXXXXXXXX
  /(?<!\d)(?:\+?63[\s.-]?)\(?9\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g,
  // 09XX-XXX-XXXX, 09XX XXX XXXX, (09XX) XXX-XXXX, 09XXXXXXXXX
  /(?<!\d)\(?09\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g,
  // Metro Manila & PH landlines: (02) 8XXX-XXXX or +63 2 8XXX-XXXX
  /(?<!\d)(?:\+?63[\s.-]?2|\(02\)|02)[\s.-]*[78]\d{3}[\s.-]?\d{4}(?!\d)/g,
];

const EMAIL_PATTERN =
  /[A-Za-z0-9._%+-]{1,64}\s?@\s?(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,24}/g;

const STANDALONE_ID_PATTERNS: readonly RegExp[] = [
  // PhilSys PSN (16 digits grouped 4-4-4-4; allows faded/missing hyphens)
  /(?<!\d)\d{4}[\s\-–—.]\d{4}[\s\-–—.]\d{4}[\s\-–—.]\d{4}(?!\d)/g,
  // PhilHealth (12 digits grouped 2-9-1)
  /(?<!\d)\d{2}[\s\-–—.]\d{9}[\s\-–—.]\d(?!\d)/g,
  // TIN (3-3-3 or 3-3-3-3..5)
  /(?<!\d)\d{3}[\s\-–—.]\d{3}[\s\-–—.]\d{3}(?:[\s\-–—.]\d{3,5})?(?!\d)/g,
  // SSS (2-7-1) and UMID/CRN (4-7-1)
  /(?<!\d)\d{2}[\s\-–—.]\d{7}[\s\-–—.]\d(?!\d)/g,
  /(?<!\d)\d{4}[\s\-–—.]\d{7}[\s\-–—.]\d(?!\d)/g,
];

// Standalone header-only label lines (for stacked forms even WITHOUT a trailing colon)
const STACKED_LABEL_RULES: ReadonlyArray<{ kind: PiiKind; regex: RegExp }> = [
  {
    kind: 'name',
    regex: /^(?:patient(?:'s)?\s+name|full\s+name|name\s+of\s+patient|buong\s+pangalan|pangalan|px\s+name)\s*[:\-.\s]*$/i,
  },
  {
    kind: 'birth_date',
    regex: /^(?:petsa\s+ng\s+kapanganakan|date\s+of\s+birth|birth\s*date|birthday|b-?day|d\.?[o0]\.?b\.?|kapanganakan|kaarawan)\s*[:\-.\s]*$/i,
  },
  {
    kind: 'address',
    regex: /^(?:permanent\s+address|present\s+address|home\s+address|complete\s+address|address|tirahan)\s*[:\-.\s]*$/i,
  },
  {
    kind: 'id_number',
    regex: /^(?:patient\s+id|patient\s+no\.?|hospital\s+no\.?|hosp\.?\s+no\.?|chart\s+no\.?|case\s+no\.?|philhealth(?:\s+pin|\s+no\.?|\s+id)?|phic(?:\s+no\.?)?|philsys(?:\s+no\.?|\s+id)?|psn|mrn|tin(?:\s+no\.?)?|sss(?:\s+no\.?)?|umid(?:\s+no\.?)?|crn(?:\s+no\.?)?|osca(?:\s+id|\s+no\.?)?|senior\s+citizen(?:\s+id|\s+no\.?)?|pwd(?:\s+id|\s+no\.?)?|member(?:\s+id|\s+no\.?)?|policy(?:\s+no\.?)?|hmo(?:\s+card\s+no\.?|\s+no\.?)?|id\s+no\.?)\s*[:#\-\.\s]*$/i,
  },
];

// Any field label that marks the boundary of a previous labeled field's value
const STOP_LABEL_RE =
  /(?:^|\s)(?:patient\s+name|full\s+name|last\s+name|first\s+name|middle\s+name|surname|name|pangalan|buong\s+pangalan|pasyente|px(?:\s+name)?|patient\s+id|patient\s+no\.?|hospital\s+no\.?|hosp\.?\s+no\.?|chart\s+no\.?|case\s+no\.?|mrn|philhealth(?:\s+pin)?|phic|philsys|psn|tin|sss|umid|crn|osca|senior\s+citizen|pwd(?:\s+id)?|member(?:\s+id|\s+no\.?)|policy(?:\s+no\.?)|pin|hmo|card\s+no\.?|account\s+no\.?|license\s+no\.?|prc|id\s+no\.?|id\s*#|date\s+of\s+birth|birth\s*date|birthday|b-?day|d\.?[o0]\.?b\.?|born|petsa\s+ng\s+kapanganakan|kapanganakan|kaarawan|home\s+address|present\s+address|permanent\s+address|address|residence|tirahan|mobile(?:\s+no\.?|\s+number)?|mob\.?(?:\s+no\.?)?|phone(?:\s+no\.?|\s+number)?|cell(?:phone)?|cel\.?(?:\s+no\.?)?|cp(?:\s+no\.?|\s*#)?|contact(?:\s+no\.?|\s+number)?|tel(?:ephone)?(?:\s+no\.?)?|email(?:\s+address)?|e-mail|age|edad|sex|gender|kasarian|room|ward|bed|doctor|physician|dr\.|report\s+date|collection\s+date|test\s+date|date\s+printed|date\s+collected|date\s+reported|date\s+tested|specimen|date|time|ref(?:erence)?|accession|order\s+no\.?|lab\s+no\.?)(?:\s*[:#-]|\b)/i;

const LABELED_FIELD_RULES: ReadonlyArray<{ kind: PiiKind; regex: RegExp }> = [
  {
    kind: 'name',
    regex:
      /\b(?:patient\s+name|full\s+name|last\s+name|first\s+name|surname|buong\s+pangalan|pangalan|pasyente|px(?:\s+name)?|name|patient|n[a@][nw]e(?=\s*[:\-])|[hm]ame(?=\s*[:\-]))\s*(?:[:\-]|\s+(?=[A-Z]))/gi,
  },
  {
    kind: 'birth_date',
    regex:
      /\b(?:petsa\s+ng\s+kapanganakan|date\s+of\s+birth|birth\s*date|birthday|b-?day|d\.?[o0]\.?b\.?|kapanganakan|kaarawan|born)\s*(?:[:\-]|\s+)/gi,
  },
  {
    kind: 'address',
    regex:
      /\b(?:permanent\s+address|present\s+address|home\s+address|address|residence|tirahan)\s*(?:[:\-]|\s+)/gi,
  },
  {
    kind: 'id_number',
    regex:
      /\b(?:patient\s+id|patient\s+no\.?|hospital\s+no\.?|hosp\.?\s+no\.?|chart\s+no\.?|case\s+no\.?|account\s+no\.?|card\s+no\.?|license\s+no\.?|philhealth(?:\s+pin|\s+no\.?|\s+id)?|phic(?:\s+no\.?)?|philsys(?:\s+no\.?|\s+id)?|psn|mrn|tin(?:\s+no\.?)?|sss(?:\s+no\.?)?|umid(?:\s+no\.?)?|crn(?:\s+no\.?)?|osca(?:\s+id|\s+no\.?)?|senior\s+citizen(?:\s+id|\s+no\.?)?|pwd(?:\s+id|\s+no\.?)?|member(?:\s+id|\s+no\.?)?|policy(?:\s+no\.?)?|hmo(?:\s+card\s+no\.?|\s+no\.?)?|id\s+no\.?|id\s*#|pin(?:\s+no\.?)?|prc(?:\s+no\.?)?)\s*(?:[:#\-]|\s+)/gi,
  },
  {
    kind: 'phone',
    regex:
      /\b(?:mobile(?:\s+no\.?|\s+number)?|mob\.?(?:\s+no\.?)?|cell(?:phone)?(?:\s+no\.?)?|cel\.?(?:\s+no\.?)?|cp(?:\s+no\.?|\s*#)?|tel(?:ephone)?(?:\s+no\.?)?|contact(?:\s+no\.?|\s+number)?|phone(?:\s+no\.?|\s+number)?)\s*[:#\-]\s*/gi,
  },
];

// Filipino & English month names for birth date validation
const MONTH_NAME_RE =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|enero|pebrero|marso|abril|mayo|hunyo|hulyo|agosto|setyembre|oktubre|nobyembre|disyembre)\b/i;

/**
 * Corrects common OCR digit confusions inside candidate numeric phone/ID text
 * (e.g. "O917-555-O199" -> "0917-555-0199") for matching only — never modifies images.
 */
function normalizeOcrDigits(text: string): string {
  return text.replace(
    /(?<=[0-9+\-(.\s])[Oo](?=[0-9\-.\s)])|(?<=[0-9+\-(.\s])[Il](?=[0-9\-.\s)])/g,
    (ch) => (ch === 'O' || ch === 'o' ? '0' : '1'),
  );
}

/**
 * Splits a single OCR line into column word indices where there is a large
 * horizontal gap (multi-column headers like "Patient Name: ROSA   Age: 42").
 */
function stopIndexAtColumnGap(
  words: readonly OcrWord[],
  startIdx: number,
  endIdx: number,
): number {
  if (endIdx - startIdx <= 1) return endIdx;
  const lineH = Math.max(
    12,
    (words[startIdx]?.bbox.y1 ?? 0) - (words[startIdx]?.bbox.y0 ?? 0),
  );
  const gapThreshold = Math.max(lineH * 2.4, 60);
  for (let i = startIdx; i < endIdx - 1; i += 1) {
    const curr = words[i];
    const next = words[i + 1];
    if (!curr || !next) continue;
    if (next.bbox.x0 - curr.bbox.x1 > gapThreshold) {
      return i + 1;
    }
  }
  return endIdx;
}

// Avoid matching "Patient ID" or "Patient No" as a "name" label!
const PATIENT_NOT_NAME_RE = /^\s*(?:id|no\.?|number|#|portal|code|type)\b/i;

// Exclude clinical dates from birth_date even if OCR slightly shifts phrasing
const CLINICAL_DATE_PREFIX_RE =
  /(?:report|collection|test|sample|specimen|exam|printed|issued|received|released|admission|discharge|visit|follow[\s-]?up|order)\s+$/i;

// Continuation heuristic for 2-line wrapped PH addresses
const PH_ADDRESS_CONTINUATION_RE =
  /\b(?:brgy\.?|barangay|st\.?|street|ave\.?|avenue|rd\.?|road|blvd\.?|boulevard|subd\.?|subdivision|village|purok|sitio|zone|phase|lot|blk\.?|block|city|manila|quezon|makati|taguig|pasig|mandaluyong|pasay|paranaque|para\u00f1aque|caloocan|marikina|muntinlupa|las\s+pi\u00f1as|las\s+pinas|valenzuela|cebu|davao|iloilo|baguio|cavite|laguna|bulacan|rizal|pampanga|batangas|philippines|\d{4})\b/i;

const LINE_STARTS_WITH_LABEL_RE =
  /^\s*(?:patient|full\s+name|name|pangalan|pasyente|age|edad|sex|gender|kasarian|date|dob|birth|kapanganakan|mobile|phone|cell|tel|contact|email|e-mail|address|tirahan|philhealth|phic|tin|sss|umid|philsys|psn|mrn|hospital|chart|case|room|ward|doctor|physician|dr\.|hemoglobin|hematocrit|wbc|rbc|platelet|glucose|fbs|creatinine|alt|ast|cholesterol|bp|blood\s+pressure|temp|pulse|result|remarks|notes)\b\s*[:#\-]?/i;

function isLikelyValue(kind: PiiKind, value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  if (kind === 'phone') {
    const normalized = normalizeOcrDigits(trimmed);
    const digits = normalized.replace(/\D/g, '');
    return digits.length >= 7;
  }
  if (kind === 'id_number') {
    return /\d/.test(normalizeOcrDigits(trimmed));
  }
  if (kind === 'birth_date') {
    return /\d/.test(normalizeOcrDigits(trimmed)) || MONTH_NAME_RE.test(trimmed);
  }
  if (kind === 'name') {
    return /[A-Za-z\u00C0-\u024F]/.test(trimmed);
  }
  return /[A-Za-z0-9]/.test(trimmed);
}

function findStopIndex(rest: string): number {
  const match = STOP_LABEL_RE.exec(rest);
  if (!match || match.index === undefined) return rest.length;
  // Require the stop label not to be at index 0 unless it's immediately another field
  if (match.index === 0) return 0;
  return match.index;
}

function isContinuationLineBelow(current: OcrLine, next: OcrLine): boolean {
  const currH = Math.max(8, current.bbox.y1 - current.bbox.y0);
  const gapY = next.bbox.y0 - current.bbox.y1;
  if (gapY < -currH * 0.5 || gapY > currH * 2.8) return false;
  // Check horizontal overlap or close left alignment
  const overlap = Math.min(current.bbox.x1, next.bbox.x1) - Math.max(current.bbox.x0, next.bbox.x0);
  const closeLeft = Math.abs(next.bbox.x0 - current.bbox.x0) < Math.max(120, (current.bbox.x1 - current.bbox.x0) * 0.8);
  return overlap > 0 || closeLeft;
}

function rectIou(a: NormalizedRect, b: NormalizedRect): number {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.width, b.x + b.width);
  const iy1 = Math.min(a.y + a.height, b.y + b.height);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  const inter = (ix1 - ix0) * (iy1 - iy0);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function containsRect(outer: NormalizedRect, inner: NormalizedRect): boolean {
  const eps = 0.008;
  return (
    outer.x <= inner.x + eps &&
    outer.y <= inner.y + eps &&
    outer.x + outer.width >= inner.x + inner.width - eps &&
    outer.y + outer.height >= inner.y + inner.height - eps
  );
}

function unionNormRect(a: NormalizedRect, b: NormalizedRect): NormalizedRect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.width, b.x + b.width);
  const y1 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function deduplicateBoxes(boxes: RedactionBox[]): RedactionBox[] {
  const out: RedactionBox[] = [];
  for (const box of boxes) {
    let merged = false;
    for (let i = 0; i < out.length; i += 1) {
      const existing = out[i];
      if (!existing) continue;
      if (
        existing.piiKind === box.piiKind &&
        (rectIou(existing.rect, box.rect) >= 0.45 ||
          containsRect(existing.rect, box.rect) ||
          containsRect(box.rect, existing.rect))
      ) {
        existing.rect = unionNormRect(existing.rect, box.rect);
        merged = true;
        break;
      }
      // If a broader identical-area labeled box completely covers a narrower duplicate
      // of a different type (e.g., PhilHealth ID value already matched as both standalone
      // and labeled ID), skip the duplicate.
      if (rectIou(existing.rect, box.rect) >= 0.75) {
        existing.rect = unionNormRect(existing.rect, box.rect);
        merged = true;
        break;
      }
    }
    if (!merged) {
      out.push(box);
    }
  }
  return out;
}

/**
 * Detects likely Philippine personal details from OCR lines & word bounding boxes.
 * NEVER retains or returns the raw OCR text — returned boxes store only
 * normalized geometry, category (`piiKind`), and generic UI label.
 */
export function detectPiiFromOcrLines(
  lines: readonly OcrLine[],
  imageWidth: number,
  imageHeight: number,
): RedactionBox[] {
  if (imageWidth <= 0 || imageHeight <= 0 || lines.length === 0) {
    return [];
  }

  const boundedLines = lines.length > MAX_OCR_LINES ? lines.slice(0, MAX_OCR_LINES) : lines;
  const layouts = boundedLines.map(buildLineLayout).filter((l) => l.joined.length > 0);
  const candidates: CandidateMatch[] = [];

  for (let li = 0; li < layouts.length; li += 1) {
    const layout = layouts[li];
    if (!layout) continue;
    const text = layout.joined;
    const digitText = normalizeOcrDigits(text);

    // 1. Standalone PH phone & mobile numbers (with OCR digit-confusion tolerance)
    for (const pattern of PHONE_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(digitText)) !== null) {
        const bbox = bboxForCharRange(layout, match.index, match.index + match[0].length);
        if (bbox) candidates.push({ kind: 'phone', bbox });
      }
    }

    // 2. Email addresses
    EMAIL_PATTERN.lastIndex = 0;
    let emailMatch: RegExpExecArray | null;
    while ((emailMatch = EMAIL_PATTERN.exec(text)) !== null) {
      const bbox = bboxForCharRange(
        layout,
        emailMatch.index,
        emailMatch.index + emailMatch[0].length,
      );
      if (bbox) candidates.push({ kind: 'email', bbox });
    }

    // 3. Standalone PH government ID numbers (with OCR digit-confusion tolerance)
    for (const pattern of STANDALONE_ID_PATTERNS) {
      pattern.lastIndex = 0;
      let idMatch: RegExpExecArray | null;
      while ((idMatch = pattern.exec(digitText)) !== null) {
        const bbox = bboxForCharRange(
          layout,
          idMatch.index,
          idMatch.index + idMatch[0].length,
        );
        if (bbox) candidates.push({ kind: 'id_number', bbox });
      }
    }

    // 3b. Stacked standalone label lines (even without trailing colon), e.g.:
    //     "PATIENT NAME"  /  "SANTOS, JOSE R."
    const nextLayoutForStacked = layouts[li + 1];
    if (
      nextLayoutForStacked &&
      isContinuationLineBelow(layout.line, nextLayoutForStacked.line) &&
      !LINE_STARTS_WITH_LABEL_RE.test(nextLayoutForStacked.joined)
    ) {
      for (const stacked of STACKED_LABEL_RULES) {
        if (stacked.regex.test(text.trim())) {
          const nextStop = findStopIndex(nextLayoutForStacked.joined);
          const nextVal = nextLayoutForStacked.joined.slice(0, nextStop).trim();
          if (isLikelyValue(stacked.kind, nextVal)) {
            const valEndIdx = stopIndexAtColumnGap(
              nextLayoutForStacked.words,
              0,
              Math.min(
                nextLayoutForStacked.words.length,
                wordIndexAtChar(nextLayoutForStacked, Math.max(0, nextVal.length - 1)) + 1,
              ),
            );
            const nextBBox = unionBBox(
              nextLayoutForStacked.words.slice(0, valEndIdx).map((w) => w.bbox),
            );
            if (nextBBox) candidates.push({ kind: stacked.kind, bbox: nextBBox });
          }
          break;
        }
      }
    }

    // 4. Labeled fields (name, birth_date, address, id_number)
    for (const rule of LABELED_FIELD_RULES) {
      rule.regex.lastIndex = 0;
      let labelMatch: RegExpExecArray | null;
      while ((labelMatch = rule.regex.exec(text)) !== null) {
        const labelEnd = labelMatch.index + labelMatch[0].length;
        const prefixBeforeLabel = text.slice(0, labelMatch.index);
        const rawRest = text.slice(labelEnd);

        // Guard: "Patient ID" / "Patient No" is an ID, not a Name.
        if (
          rule.kind === 'name' &&
          /\bpatient\b/i.test(labelMatch[0]) &&
          PATIENT_NOT_NAME_RE.test(rawRest)
        ) {
          continue;
        }

        // Guard: "Name:" preceded by "Hospital ", "Clinic ", "Doctor ", "Physician "
        if (
          rule.kind === 'name' &&
          /(?:hospital|clinic|doctor|physician|lab|test|drug|med|medicine|brand|facility|center|centre)\s+$/i.test(
            prefixBeforeLabel,
          )
        ) {
          continue;
        }

        // Guard: clinical dates ("Report Date", "Collection Date") are not birth dates
        if (rule.kind === 'birth_date' && CLINICAL_DATE_PREFIX_RE.test(prefixBeforeLabel)) {
          continue;
        }

        // For labeled "Patient <space>" or "Px <space>" without colon, require punctuation
        // to avoid random prose matching "patient was seen".
        const hasPunctSeparator = /[:#\-]/.test(labelMatch[0]);
        if (
          rule.kind === 'name' &&
          !hasPunctSeparator &&
          /^\s*(?:patient|px)\s*$/i.test(labelMatch[0])
        ) {
          continue;
        }
        if (
          (rule.kind === 'id_number' || rule.kind === 'address' || rule.kind === 'birth_date') &&
          !hasPunctSeparator &&
          /^(?:address|residence|tirahan|born|pin)$/i.test(labelMatch[0].trim())
        ) {
          continue;
        }

        const trimmedLeading = rawRest.length - rawRest.trimStart().length;
        const restStart = labelEnd + trimmedLeading;
        const rest = rawRest.trimStart();
        const stopRel = findStopIndex(rest);
        const valueText = rest.slice(0, stopRel).trim();

        const bboxes: OcrBBox[] = [];
        if (isLikelyValue(rule.kind, valueText)) {
          const valStartIdx = wordIndexAtChar(layout, restStart);
          const valEndChar = restStart + valueText.length;
          const rawValEndIdx = Math.min(
            layout.words.length,
            wordIndexAtChar(layout, Math.max(restStart, valEndChar - 1)) + 1,
          );
          const valEndIdx = stopIndexAtColumnGap(layout.words, valStartIdx, rawValEndIdx);
          for (let wi = valStartIdx; wi < valEndIdx; wi += 1) {
            const w = layout.words[wi];
            if (w) bboxes.push(w.bbox);
          }
          // Fallback if word spans didn't line up
          if (bboxes.length === 0) {
            const fallback = bboxForCharRange(layout, restStart, valEndChar);
            if (fallback) bboxes.push(fallback);
          }
        }

        // If label had no value on the same line, check the line directly below.
        const nextLayout = layouts[li + 1];
        if (
          bboxes.length === 0 &&
          hasPunctSeparator &&
          nextLayout &&
          isContinuationLineBelow(layout.line, nextLayout.line) &&
          !LINE_STARTS_WITH_LABEL_RE.test(nextLayout.joined) &&
          isLikelyValue(rule.kind, nextLayout.joined)
        ) {
          const nextStop = findStopIndex(nextLayout.joined);
          const nextVal = nextLayout.joined.slice(0, nextStop).trim();
          const nextBox = bboxForCharRange(nextLayout, 0, nextVal.length);
          if (nextBox) bboxes.push(nextBox);
        }

        // For addresses, also include a wrapped second line if it looks like a PH address continuation.
        if (
          rule.kind === 'address' &&
          bboxes.length > 0 &&
          nextLayout &&
          isContinuationLineBelow(layout.line, nextLayout.line) &&
          !LINE_STARTS_WITH_LABEL_RE.test(nextLayout.joined) &&
          PH_ADDRESS_CONTINUATION_RE.test(nextLayout.joined)
        ) {
          const nextStop = findStopIndex(nextLayout.joined);
          const nextVal = nextLayout.joined.slice(0, nextStop).trim();
          const nextBox = bboxForCharRange(nextLayout, 0, nextVal.length);
          if (nextBox) bboxes.push(nextBox);
        }

        const merged = unionBBox(bboxes);
        if (merged) {
          candidates.push({ kind: rule.kind, bbox: merged });
        }
      }
    }
  }

  const rawBoxes: RedactionBox[] = candidates.map((c) => ({
    id: createBoxId(),
    rect: toPaddedNormalizedRect(c.bbox, imageWidth, imageHeight),
    source: 'ocr',
    active: true,
    piiKind: c.kind,
    label: PII_KIND_LABELS[c.kind],
  }));

  return deduplicateBoxes(rawBoxes);
}
