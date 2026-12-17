// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Grid Configuration (mm/mil, Alt-Grid, Style, Multiple) & Layer Visibility Helpers for Shield PCB Editor
import type { IntUm, ShieldLayerId } from '../../types';

export type ShieldUnit = 'mm' | 'mil';
export type ShieldGridStyle = 'dots' | 'lines' | 'off';
export type ShieldLayerPresetId = 'all' | 'top' | 'bottom' | 'silk-mech';

export interface ShieldGridConfig {
  readonly unit: ShieldUnit;
  readonly sizeUm: IntUm;
  readonly altSizeUm: IntUm;
  readonly style: ShieldGridStyle;
  readonly multiple: number;
}

export interface ShieldLayerVisibility {
  readonly 'F.Cu': boolean;
  readonly 'B.Cu': boolean;
  readonly 'F.SilkS': boolean;
  readonly 'B.SilkS': boolean;
  readonly 'Edge.Cuts': boolean;
}

export const UM_PER_MIL = 25.4;
export const SHIELD_GRID_MIN_UM: IntUm = 25;
export const SHIELD_GRID_MAX_UM: IntUm = 25400;
export const SHIELD_GRID_STORAGE_KEY = 'kcomp_shield_grid_v2';

export const ALL_SHIELD_LAYERS: ReadonlyArray<ShieldLayerId> = [
  'F.Cu',
  'B.Cu',
  'F.SilkS',
  'B.SilkS',
  'Edge.Cuts'
];

export const DEFAULT_SHIELD_GRID_CONFIG: Readonly<ShieldGridConfig> = {
  unit: 'mil',
  sizeUm: 635,
  altSizeUm: 127,
  style: 'dots',
  multiple: 4
};

export const DEFAULT_SHIELD_LAYER_VISIBILITY: Readonly<ShieldLayerVisibility> = {
  'F.Cu': true,
  'B.Cu': true,
  'F.SilkS': true,
  'B.SilkS': true,
  'Edge.Cuts': true
};

export const GRID_PRESETS_MM: ReadonlyArray<number> = [2.54, 1.27, 0.635, 0.5, 0.25, 0.1, 0.05];
export const GRID_PRESETS_MIL: ReadonlyArray<number> = [100, 50, 25, 10, 5, 1];
export const GRID_ALT_PRESETS_MM: ReadonlyArray<number> = [1.27, 0.635, 0.25, 0.1, 0.05];
export const GRID_ALT_PRESETS_MIL: ReadonlyArray<number> = [50, 25, 10, 5, 1];
export const GRID_MULTIPLE_CHOICES: ReadonlyArray<number> = [1, 2, 4, 5];

export function milToUm(mil: number): IntUm {
  return Math.round(mil * UM_PER_MIL);
}

export function umToMil(um: IntUm): number {
  return um / UM_PER_MIL;
}

export function unitToUm(val: number, unit: ShieldUnit): IntUm {
  return unit === 'mil' ? milToUm(val) : Math.round(val * 1000);
}

export function umToUnit(um: IntUm, unit: ShieldUnit): number {
  return unit === 'mil' ? umToMil(um) : um / 1000;
}

export function clampGridStepUm(um: number, fallback: IntUm): IntUm {
  if (!Number.isFinite(um) || um <= 0) return fallback;
  return Math.max(SHIELD_GRID_MIN_UM, Math.min(SHIELD_GRID_MAX_UM, Math.round(um)));
}

export function normalizeGridConfig(
  raw: Partial<ShieldGridConfig> | null | undefined
): ShieldGridConfig {
  const unit: ShieldUnit = raw?.unit === 'mil' ? 'mil' : 'mm';
  const style: ShieldGridStyle =
    raw?.style === 'lines' || raw?.style === 'off' ? raw.style : 'dots';
  const sizeUm = clampGridStepUm(
    typeof raw?.sizeUm === 'number' ? raw.sizeUm : DEFAULT_SHIELD_GRID_CONFIG.sizeUm,
    DEFAULT_SHIELD_GRID_CONFIG.sizeUm
  );
  const altSizeUm = clampGridStepUm(
    typeof raw?.altSizeUm === 'number' ? raw.altSizeUm : DEFAULT_SHIELD_GRID_CONFIG.altSizeUm,
    DEFAULT_SHIELD_GRID_CONFIG.altSizeUm
  );
  const rawMult = typeof raw?.multiple === 'number' ? Math.round(raw.multiple) : DEFAULT_SHIELD_GRID_CONFIG.multiple;
  const multiple = Number.isFinite(rawMult) ? Math.max(1, Math.min(10, rawMult)) : DEFAULT_SHIELD_GRID_CONFIG.multiple;
  return { unit, sizeUm, altSizeUm, style, multiple };
}

export function getEffectiveGridStepUm(cfg: ShieldGridConfig, altActive: boolean): IntUm {
  return altActive ? cfg.altSizeUm : cfg.sizeUm;
}

export function snapCoordToGrid(um: IntUm, cfg: ShieldGridConfig, altActive: boolean): IntUm {
  const step = getEffectiveGridStepUm(cfg, altActive);
  if (step <= 0) return um;
  return Math.round(um / step) * step;
}

function trimFixed(val: number, maxDecimals: number): string {
  return val.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

export function formatShieldLength(um: IntUm, unit: ShieldUnit): string {
  if (unit === 'mil') {
    const mil = umToMil(um);
    return `${trimFixed(mil, Math.abs(mil) < 10 ? 2 : 1)} mil`;
  }
  const mm = um / 1000;
  return `${trimFixed(mm, 3)} mm`;
}

export function formatShieldCoordValue(um: IntUm, unit: ShieldUnit): string {
  if (unit === 'mil') {
    return umToMil(um).toFixed(1);
  }
  return (um / 1000).toFixed(2);
}

export function formatShieldCoordPair(xUm: IntUm, yUm: IntUm, unit: ShieldUnit): string {
  return `X ${formatShieldCoordValue(xUm, unit)} · Y ${formatShieldCoordValue(yUm, unit)} ${unit}`;
}

export function formatGridButtonSummary(cfg: ShieldGridConfig, altActive = false): string {
  const main = formatShieldLength(cfg.sizeUm, cfg.unit);
  if (altActive) {
    return `${formatShieldLength(cfg.altSizeUm, cfg.unit)} (ALT)`;
  }
  return main;
}

export function applyLayerVisibilityPreset(preset: ShieldLayerPresetId): ShieldLayerVisibility {
  if (preset === 'top') {
    return { 'F.Cu': true, 'B.Cu': false, 'F.SilkS': true, 'B.SilkS': false, 'Edge.Cuts': true };
  }
  if (preset === 'bottom') {
    return { 'F.Cu': false, 'B.Cu': true, 'F.SilkS': false, 'B.SilkS': true, 'Edge.Cuts': true };
  }
  if (preset === 'silk-mech') {
    return { 'F.Cu': false, 'B.Cu': false, 'F.SilkS': true, 'B.SilkS': true, 'Edge.Cuts': true };
  }
  return { ...DEFAULT_SHIELD_LAYER_VISIBILITY };
}

export function countHiddenShieldLayers(
  vis: ShieldLayerVisibility,
  availableLayers: ReadonlyArray<ShieldLayerId> = ALL_SHIELD_LAYERS
): number {
  let hidden = 0;
  for (const id of availableLayers) {
    if (!vis[id]) hidden += 1;
  }
  return hidden;
}
