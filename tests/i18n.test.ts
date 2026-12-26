import { describe, expect, it } from 'vitest';
import {
  EN_COPY,
  FIL_COPY,
  getBoxDisplayLabel,
  getCopy,
} from '../src/core/i18n';

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /\bsafe\b/i,
  /nothing found/i,
  /\bligtas\b/i,
  /walang nakita/i,
  /walang nahanap/i,
];

function collectStrings(obj: unknown, out: string[] = []): string[] {
  if (typeof obj === 'string') {
    out.push(obj);
  } else if (typeof obj === 'function') {
    // Exercise sample formatter calls safely.
    const sampleArgs: ReadonlyArray<unknown[]> = [
      [0],
      [1],
      [2],
      [3],
      [1, 6],
      [45],
      [60, 58],
      [12, 8],
      ['body'],
      ['document'],
      ['hide-photo-clean.jpg'],
      ['0.6.0'],
    ];
    for (const args of sampleArgs) {
      try {
        const res = (obj as (...a: unknown[]) => unknown)(...args);
        if (typeof res === 'string') out.push(res);
      } catch {
        // Ignore mismatched sample arg arities.
      }
    }
  } else if (obj && typeof obj === 'object') {
    for (const value of Object.values(obj as Record<string, unknown>)) {
      collectStrings(value, out);
    }
  }
  return out;
}

describe('i18n copy & privacy wording invariants', () => {
  it('never says "safe", "nothing found", "ligtas", or "walang nakita" in EN or FIL', () => {
    for (const [lang, bundle] of [
      ['en', EN_COPY],
      ['fil', FIL_COPY],
    ] as const) {
      const strings = collectStrings(bundle);
      expect(strings.length).toBeGreaterThan(50);
      for (const s of strings) {
        for (const pattern of FORBIDDEN_PATTERNS) {
          expect(s, `[${lang}] "${s}" matched forbidden ${pattern}`).not.toMatch(pattern);
        }
      }
    }
  });

  it('includes urgent-care warning and self-check reminder in both languages', () => {
    expect(EN_COPY.urgentStrong.toLowerCase()).toContain('urgent');
    expect(EN_COPY.previewCautionTitle.toLowerCase()).toContain('please check the photo yourself');

    expect(FIL_COPY.urgentStrong.toLowerCase()).toContain('emergency');
    expect(FIL_COPY.previewCautionTitle.toLowerCase()).toContain('pakisuri po mismo ang litrato');
  });

  it('returns localized labels for PII categories and face suggestions', () => {
    expect(getCopy('en').piiLabels.phone).toBe('Phone number');
    expect(getCopy('fil').piiLabels.phone).toBe('Numero ng telepono');

    expect(
      getBoxDisplayLabel(
        { id: '1', rect: { x: 0, y: 0, width: 0.2, height: 0.2 }, source: 'face', active: false },
        0,
        1,
        'fil',
      ),
    ).toBe('Mukha');

    expect(
      getBoxDisplayLabel(
        { id: '2', rect: { x: 0, y: 0, width: 0.2, height: 0.2 }, source: 'face', active: false },
        1,
        2,
        'fil',
      ),
    ).toBe('Mukha 2');
  });
});
