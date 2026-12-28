// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Structure Patterns of the Current Project: Evaluation Context & Facade (Zero DOM; domain logic is in src/core/patterns/)
import {
  PATTERN_CATEGORIES,
  type PatternEvalContext
} from '../types';
import { getActiveBoard } from '../boards';
import { getDriverPackForProfile } from '../catalog';
import { state } from './state';
import { getCodeProfileMeta, normalizeCodeProfile } from './code-profiles';
import { getBatteryMonitor } from './hardware';
import {
  PATTERN_LIST,
  PATTERN_REGISTRY,
  getPatternSpec,
  isPatternId,
  listAvailablePatterns,
  normalizePatternConfig,
  parseCharList,
  resolveDefaultPatternConfig,
  resolveParserSource,
  resolveParserSourceLabel
} from './patterns';

export {
  PATTERN_CATEGORIES,
  PATTERN_LIST,
  PATTERN_REGISTRY,
  getPatternSpec,
  isPatternId,
  listAvailablePatterns,
  normalizePatternConfig,
  parseCharList,
  resolveDefaultPatternConfig,
  resolveParserSource,
  resolveParserSourceLabel
};

export function buildPatternEvalContextFromState(): PatternEvalContext {
  const board = getActiveBoard();
  const codeProfile = normalizeCodeProfile(state.codeProfile, board);
  const profileMeta = getCodeProfileMeta(codeProfile, board);
  const activeCompIds = new Set<string>((state.active || []).map((i) => i.compId));
  const activeOnboardIds = new Set<string>(
    Object.entries(state.onboard || {})
      .filter(([, on]) => Boolean(on))
      .map(([id]) => id)
  );

  return {
    board,
    codeProfile,
    language: profileMeta.language,
    activeCompIds,
    activeOnboardIds,
    onboardVariants: { ...(state.onboardVariants || {}) },
    existingInstances: state.codeBlocks || [],
    driverPack: getDriverPackForProfile(codeProfile, board.mcu, board.defaultDriverPackId),
    batteryMonitor: getBatteryMonitor()
  };
}

export function hasBlockType(type: string): boolean {
  return (state.codeBlocks || []).some((b) => b.type === type);
}
