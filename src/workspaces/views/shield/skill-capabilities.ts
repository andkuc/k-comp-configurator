// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 3-Tier Skill Capabilities Matrix (Beginner / Intermediate / Professional) for the Shield PCB Editor
import type { ShieldLayerId } from '../../../types';
import type { SkillLevelPreset } from '../../../store/settings-types';

export type ShieldSkillLevel = 'beginner' | 'intermediate' | 'professional';

export interface ShieldSkillCapabilities {
  readonly level: ShieldSkillLevel;
  readonly isBeginner: boolean;
  readonly isIntermediate: boolean;
  readonly isPro: boolean;
  /** Beginner filters tool rail to phase-relevant core tools; Intermediate/Pro show full set with phase emphasis. */
  readonly filterToolsByPhase: boolean;
  readonly showCommandLineToggle: boolean;
  readonly commandLineDefaultOpen: boolean;
  readonly allowMilUnit: boolean;
  readonly allowCustomGridSize: boolean;
  readonly allowAltGrid: boolean;
  readonly allowCncFabProfile: boolean;
  readonly allowIpcOverlay: boolean;
  /** Section view: height of the plan, map of the air gaps and list of the layers. All levels see the same picture. */
  readonly allowSectionDetails: boolean;
  readonly allowPourAdvancedOptions: boolean;
  readonly allowFreeCopperLayers: boolean;
  readonly availableLayers: ReadonlyArray<ShieldLayerId>;
  readonly gridPresetsMm: ReadonlyArray<number>;
  readonly gridPresetsMil: ReadonlyArray<number>;
}

const SKILL_RANK: Readonly<Record<ShieldSkillLevel, number>> = {
  beginner: 0,
  intermediate: 1,
  professional: 2
};

export function resolveShieldSkillLevel(preset: SkillLevelPreset): ShieldSkillLevel {
  if (preset === 'beginner') return 'beginner';
  if (preset === 'intermediate') return 'intermediate';
  return 'professional';
}

export function meetsShieldSkill(
  current: ShieldSkillLevel,
  required: ShieldSkillLevel
): boolean {
  return SKILL_RANK[current] >= SKILL_RANK[required];
}

export function getShieldSkillCapabilities(preset: SkillLevelPreset): ShieldSkillCapabilities {
  const level = resolveShieldSkillLevel(preset);
  if (level === 'beginner') {
    return {
      level,
      isBeginner: true,
      isIntermediate: false,
      isPro: false,
      filterToolsByPhase: true,
      showCommandLineToggle: false,
      commandLineDefaultOpen: false,
      allowMilUnit: false,
      allowCustomGridSize: false,
      allowAltGrid: false,
      allowCncFabProfile: false,
      allowIpcOverlay: false,
      allowSectionDetails: false,
      allowPourAdvancedOptions: false,
      allowFreeCopperLayers: false,
      availableLayers: ['F.Cu', 'B.Cu', 'F.SilkS'],
      gridPresetsMm: [2.54, 1.27, 0.635],
      gridPresetsMil: []
    };
  }
  if (level === 'intermediate') {
    return {
      level,
      isBeginner: false,
      isIntermediate: true,
      isPro: false,
      filterToolsByPhase: false,
      showCommandLineToggle: true,
      commandLineDefaultOpen: false,
      allowMilUnit: true,
      allowCustomGridSize: true,
      allowAltGrid: true,
      allowCncFabProfile: false,
      allowIpcOverlay: false,
      allowSectionDetails: true,
      allowPourAdvancedOptions: false,
      allowFreeCopperLayers: false,
      availableLayers: ['F.Cu', 'B.Cu', 'F.SilkS', 'B.SilkS', 'Edge.Cuts'],
      gridPresetsMm: [2.54, 1.27, 0.635, 0.5, 0.25],
      gridPresetsMil: [100, 50, 25, 10]
    };
  }
  return {
    level,
    isBeginner: false,
    isIntermediate: false,
    isPro: true,
    filterToolsByPhase: false,
    showCommandLineToggle: true,
    commandLineDefaultOpen: true,
    allowMilUnit: true,
    allowCustomGridSize: true,
    allowAltGrid: true,
    allowCncFabProfile: true,
    allowIpcOverlay: true,
    allowSectionDetails: true,
    allowPourAdvancedOptions: true,
    allowFreeCopperLayers: true,
    availableLayers: ['F.Cu', 'B.Cu', 'F.SilkS', 'B.SilkS', 'Edge.Cuts'],
    gridPresetsMm: [2.54, 1.27, 0.635, 0.5, 0.25, 0.1, 0.05],
    gridPresetsMil: [100, 50, 25, 10, 5, 1]
  };
}
