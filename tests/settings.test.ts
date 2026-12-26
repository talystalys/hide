import { describe, expect, it } from 'vitest';
import { analyzeClarityFromRgba } from '../src/core/clarity';
import {
  DEFAULT_SETTINGS,
  getClaritySharpnessDelta,
  getExportProfileForSettings,
  getFaceScanConfig,
  resolveEffectiveTheme,
} from '../src/core/settings';

describe('settings helpers', () => {
  it('resolves effective theme from preference and system dark flag', () => {
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');
    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');
  });

  it('computes face scan depth & sensitivity configs matching ver. 1.0.1 defaults', () => {
    const def = getFaceScanConfig(DEFAULT_SETTINGS.faceScanDepth, DEFAULT_SETTINGS.faceSensitivity);
    expect(def).toEqual({
      runFinePass: true,
      fineOverlap: 0.30,
      fullMinScore: 0.48,
      mediumMinScore: 0.55,
      fineMinScore: 0.62,
      fineMaxTileFraction: 0.65,
    });

    const fast = getFaceScanConfig('fast', 'standard');
    expect(fast.runFinePass).toBe(false);

    const thoroughRecall = getFaceScanConfig('thorough', 'high_recall');
    expect(thoroughRecall.runFinePass).toBe(true);
    expect(thoroughRecall.fineOverlap).toBe(0.35);
    expect(thoroughRecall.fullMinScore).toBe(0.42);
    expect(thoroughRecall.fineMinScore).toBe(0.52);

    const lowFp = getFaceScanConfig('balanced', 'low_fp');
    expect(lowFp.fullMinScore).toBe(0.55);
    expect(lowFp.fineMinScore).toBe(0.68);
  });

  it('applies clarity strictness delta and export size/quality presets cleanly', () => {
    expect(getClaritySharpnessDelta('lenient')).toBe(-8);
    expect(getClaritySharpnessDelta('standard')).toBe(0);
    expect(getClaritySharpnessDelta('strict')).toBe(8);

    expect(getExportProfileForSettings('document', 'standard', 'standard')).toEqual({
      maxEdge: 1600,
      quality: 0.88,
      filename: 'hide-document-clean.jpg',
    });
    expect(getExportProfileForSettings('body', 'compact', 'high')).toEqual({
      maxEdge: 960,
      quality: 0.92,
      filename: 'hide-photo-clean.jpg',
    });
    expect(getExportProfileForSettings('document', 'compact', 'high')).toEqual({
      maxEdge: 1280,
      quality: 0.94,
      filename: 'hide-document-clean.jpg',
    });
  });

  it('adjusts clarity target threshold based on strictness setting', () => {
    const w = 160;
    const h = 120;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h * 4; i += 4) {
      rgba[i] = 140;
      rgba[i + 1] = 140;
      rgba[i + 2] = 140;
      rgba[i + 3] = 255;
    }

    const lenient = analyzeClarityFromRgba(rgba, w, h, 'document', 'lenient');
    const standard = analyzeClarityFromRgba(rgba, w, h, 'document', 'standard');
    const strict = analyzeClarityFromRgba(rgba, w, h, 'document', 'strict');

    expect(lenient.metrics.minSharpnessTarget).toBe(standard.metrics.minSharpnessTarget - 8);
    expect(strict.metrics.minSharpnessTarget).toBe(standard.metrics.minSharpnessTarget + 8);
  });
});
