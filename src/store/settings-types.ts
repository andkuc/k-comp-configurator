// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Type Contracts, Presets & Normalization Helpers for UserSettingsStore
import type { CompilerServerProfile } from '../services/compiler-provider';

export type SkillLevelPreset = 'beginner' | 'intermediate' | 'professional' | 'custom';
export type NamedSkillPreset = Exclude<SkillLevelPreset, 'custom'>;
export type UiScalePreset = 'compact' | 'normal' | 'large';

/** Sections of the Settings modal, in navigation order (`docs/archive/SETTINGS_CONCEPT.md`, #65). */
export const SETTINGS_SECTION_IDS = ['level', 'display', 'compile', 'project', 'extensions'] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export const FONT_SCALE_MIN = 0.86;
export const FONT_SCALE_MAX = 1.3;
export const FONT_SCALE_STEP = 0.02;
export const DEFAULT_FONT_SCALE = 1;

export const UI_SCALE_FACTORS: Readonly<Record<UiScalePreset, number>> = {
  compact: 0.92,
  normal: 1,
  large: 1.12
};

export interface FeatureSettings {
  /** Hardware & Pin Mapping */
  optionalPins: boolean;
  powerRailSwitch: boolean;
  i2cAddressSwitch: boolean;
  advancedWireTools: boolean;
  discreteCircuits: boolean;
  /** Batteries and power adapters; independent of `discreteCircuits`. */
  powerSources: boolean;
  /** Code & Reference */
  codeBlocks: boolean;
  apiBrowser: boolean;
  codeProfiles: boolean;
  /** Device & Workspaces */
  deviceWorkspace: boolean;
  plotterFft: boolean;
  shieldWorkspace: boolean;
  /** Preview Workspaces */
  previewWorkspaces: boolean;
}

export type FeatureKey = keyof FeatureSettings;

export interface UserSettingsState {
  /** Derived label: `basePreset` while the features match it, otherwise `'custom'`. */
  preset: SkillLevelPreset;
  /** The experience level the user chose; every behaviour beyond the 13 feature flags follows it (#64). */
  basePreset: NamedSkillPreset;
  features: FeatureSettings;
  /** Local-only UI typography scale multiplier (0.86–1.30 in 0.02 steps). */
  uiFontScale: number;
  /** Local-only code/monitor/API typography scale multiplier (0.86–1.30 in 0.02 steps). */
  codeFontScale: number;
  /** Local-only compile server profiles (stored in localStorage, never in .kcomp.json or #cfg=). */
  compilerServers: CompilerServerProfile[];
  /** Active compile server profile ID, or null for serverless (local .hex/.bin upload only) mode. */
  activeCompilerServerId: string | null;
}

export const SETTINGS_STORAGE_KEY = 'kcomp_settings_v1';
export const DEFAULT_SKILL_PRESET: NamedSkillPreset = 'professional';

export const DEFAULT_LOCAL_COMPILER_SERVER: Readonly<CompilerServerProfile> = {
  id: 'local-docker',
  label: 'Local (Docker)',
  url: 'http://localhost:8787',
  builtin: true
};

export const SKILL_PRESETS: Readonly<Record<NamedSkillPreset, Readonly<FeatureSettings>>> = {
  beginner: {
    optionalPins: false,
    powerRailSwitch: false,
    i2cAddressSwitch: false,
    advancedWireTools: false,
    discreteCircuits: false,
    powerSources: false,
    codeBlocks: true,
    apiBrowser: true,
    codeProfiles: false,
    deviceWorkspace: true,
    plotterFft: false,
    shieldWorkspace: false,
    previewWorkspaces: false
  },
  intermediate: {
    optionalPins: true,
    powerRailSwitch: false,
    i2cAddressSwitch: true,
    advancedWireTools: true,
    discreteCircuits: false,
    powerSources: true,
    codeBlocks: true,
    apiBrowser: true,
    codeProfiles: false,
    deviceWorkspace: true,
    plotterFft: false,
    shieldWorkspace: true,
    previewWorkspaces: false
  },
  professional: {
    optionalPins: true,
    powerRailSwitch: true,
    i2cAddressSwitch: true,
    advancedWireTools: true,
    discreteCircuits: true,
    powerSources: true,
    codeBlocks: true,
    apiBrowser: true,
    codeProfiles: true,
    deviceWorkspace: true,
    plotterFft: true,
    shieldWorkspace: true,
    previewWorkspaces: true
  }
};

export const FEATURE_KEYS: ReadonlyArray<FeatureKey> = [
  'optionalPins',
  'powerRailSwitch',
  'i2cAddressSwitch',
  'advancedWireTools',
  'discreteCircuits',
  'powerSources',
  'codeBlocks',
  'apiBrowser',
  'codeProfiles',
  'deviceWorkspace',
  'plotterFft',
  'shieldWorkspace',
  'previewWorkspaces'
];

export function isNamedPreset(val: string | null | undefined): val is NamedSkillPreset {
  return val === 'beginner' || val === 'intermediate' || val === 'professional';
}

export function isUiScalePreset(val: unknown): val is UiScalePreset {
  return val === 'compact' || val === 'normal' || val === 'large';
}

/** Clamps a font scale factor to `[0.86, 1.30]` and snaps cleanly to 2% (`0.02`) increments. */
export function normalizeFontScale(raw: unknown): number {
  if (isUiScalePreset(raw)) return UI_SCALE_FACTORS[raw];
  const n = typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_FONT_SCALE;
  const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, n));
  const snapped = Math.round(clamped / FONT_SCALE_STEP) * FONT_SCALE_STEP;
  return Number(snapped.toFixed(2));
}

export function detectMatchingUiScalePreset(scale: number): UiScalePreset | null {
  const norm = normalizeFontScale(scale);
  for (const key of ['compact', 'normal', 'large'] as const) {
    if (Math.abs(UI_SCALE_FACTORS[key] - norm) < 0.001) return key;
  }
  return null;
}

/** Feature keys whose value differs from the given preset, in `FEATURE_KEYS` order. */
export function diffFromPreset(preset: NamedSkillPreset, features: Readonly<FeatureSettings>): FeatureKey[] {
  const ref = SKILL_PRESETS[preset];
  return FEATURE_KEYS.filter((k) => features[k] !== ref[k]);
}

/** `base` while `features` equal its preset, otherwise `'custom'`. */
export function resolvePresetLabel(base: NamedSkillPreset, features: Readonly<FeatureSettings>): SkillLevelPreset {
  return diffFromPreset(base, features).length === 0 ? base : 'custom';
}

/** Named preset with the fewest differing flags; ties go to the higher level (legacy `custom` migration, #64). */
export function nearestNamedPreset(features: Readonly<FeatureSettings>): NamedSkillPreset {
  let best: NamedSkillPreset = 'professional';
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const name of ['professional', 'intermediate', 'beginner'] as const) {
    const diff = diffFromPreset(name, features).length;
    if (diff < bestDiff) {
      best = name;
      bestDiff = diff;
    }
  }
  return best;
}

export function detectMatchingPreset(features: Readonly<FeatureSettings>): SkillLevelPreset {
  for (const name of ['beginner', 'intermediate', 'professional'] as const) {
    const ref = SKILL_PRESETS[name];
    if (FEATURE_KEYS.every((k) => features[k] === ref[k])) {
      return name;
    }
  }
  return 'custom';
}
