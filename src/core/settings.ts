import type { ModeExportProfile, PhotoMode } from '../types';

export type ThemePreference = 'system' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';
export type FaceScanDepth = 'fast' | 'balanced' | 'thorough';
export type FaceSensitivity = 'standard' | 'high_recall' | 'low_fp';
export type ClarityStrictness = 'standard' | 'lenient' | 'strict';
export type ExportQualityPreset = 'standard' | 'high';
export type ExportSizePreset = 'standard' | 'compact';

export interface AppSettings {
  theme: ThemePreference;
  autoOcr: boolean;
  autoFace: boolean;
  faceScanDepth: FaceScanDepth;
  faceSensitivity: FaceSensitivity;
  clarityStrictness: ClarityStrictness;
  exportQuality: ExportQualityPreset;
  exportSize: ExportSizePreset;
  alwaysShowClarityDetails: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  autoOcr: true,
  autoFace: true,
  faceScanDepth: 'balanced',
  faceSensitivity: 'standard',
  clarityStrictness: 'standard',
  exportQuality: 'standard',
  exportSize: 'standard',
  alwaysShowClarityDetails: false,
};

export function createDefaultSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS };
}

export function resolveEffectiveTheme(
  pref: ThemePreference,
  systemPrefersDark: boolean,
): EffectiveTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemPrefersDark ? 'dark' : 'light';
}

export interface FaceScanConfig {
  runFinePass: boolean;
  fineOverlap: number;
  fullMinScore: number;
  mediumMinScore: number;
  fineMinScore: number;
  fineMaxTileFraction: number;
}

export function getFaceScanConfig(
  depth: FaceScanDepth,
  sensitivity: FaceSensitivity,
): FaceScanConfig {
  let fullMinScore = 0.48;
  let mediumMinScore = 0.55;
  let baseFine = 0.62;

  if (sensitivity === 'high_recall') {
    fullMinScore = 0.42;
    mediumMinScore = 0.50;
    baseFine = 0.56;
  } else if (sensitivity === 'low_fp') {
    fullMinScore = 0.55;
    mediumMinScore = 0.62;
    baseFine = 0.68;
  }

  if (depth === 'fast') {
    return {
      runFinePass: false,
      fineOverlap: 0.30,
      fullMinScore,
      mediumMinScore,
      fineMinScore: baseFine,
      fineMaxTileFraction: 0.65,
    };
  }

  if (depth === 'thorough') {
    return {
      runFinePass: true,
      fineOverlap: 0.35,
      fullMinScore,
      mediumMinScore,
      fineMinScore: Math.max(0.50, +(baseFine - 0.04).toFixed(2)),
      fineMaxTileFraction: 0.70,
    };
  }

  return {
    runFinePass: true,
    fineOverlap: 0.30,
    fullMinScore,
    mediumMinScore,
    fineMinScore: baseFine,
    fineMaxTileFraction: 0.65,
  };
}

export function getClaritySharpnessDelta(strictness: ClarityStrictness): number {
  switch (strictness) {
    case 'lenient':
      return -8;
    case 'strict':
      return 8;
    case 'standard':
    default:
      return 0;
  }
}

export function getExportProfileForSettings(
  mode: PhotoMode,
  size: ExportSizePreset,
  quality: ExportQualityPreset,
): ModeExportProfile {
  const filename =
    mode === 'document' ? 'hide-document-clean.jpg' : 'hide-photo-clean.jpg';

  const maxEdge =
    mode === 'document'
      ? size === 'compact'
        ? 1280
        : 1600
      : size === 'compact'
        ? 960
        : 1280;

  const jpegQuality =
    mode === 'document'
      ? quality === 'high'
        ? 0.94
        : 0.88
      : quality === 'high'
        ? 0.92
        : 0.85;

  return {
    maxEdge,
    quality: jpegQuality,
    filename,
  };
}
