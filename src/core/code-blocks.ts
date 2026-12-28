// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Structure Patterns of a Project: Evaluation Context & Facade (Zero DOM; domain logic is in src/core/patterns/)
import { PATTERN_CATEGORIES, type BoardOnboardPeripheral, type DerivedWorkspace, type Design, type PatternEvalContext } from '../types';
import { boardOf, getOnboardDipIds } from '../boards';
import { getDriverPackForProfile } from '../catalog';
import { getCodeProfileMeta, normalizeCodeProfile } from './code-profiles';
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

/** What the DIP switches say decides about the code: a part that a module has pushed off its pins gets none. */
type PatternFacts = Pick<DerivedWorkspace, 'dipStates' | 'batteryMonitor'>;

/** A part of the board that the sketch may talk to. A module in the wireless slot is one of its own, so the slot alone is not. */
function hasCode(design: Design, ob: BoardOnboardPeripheral, { dipStates }: PatternFacts): boolean {
  if (!design.onboard[ob.id]) return false;
  const dipIds = getOnboardDipIds(ob);
  const dips = dipStates.filter((d) => dipIds.includes(d.id));
  return !dips.length || dips.some((d) => d.on);
}

/** What the structure patterns know about the project, in the panel as in the sketch. */
export function buildPatternContext(design: Design, facts: PatternFacts): PatternEvalContext {
  const board = boardOf(design);
  const codeProfile = normalizeCodeProfile(design.codeProfile, board);
  return {
    board,
    codeProfile,
    language: getCodeProfileMeta(codeProfile, board).language,
    activeCompIds: new Set(design.active.map((i) => i.compId)),
    activeOnboardIds: new Set(board.onboardPeripherals.filter((ob) => hasCode(design, ob, facts)).map((ob) => ob.id)),
    onboardVariants: design.onboardVariants,
    existingInstances: design.codeBlocks,
    driverPack: getDriverPackForProfile(codeProfile, board.mcu, board.defaultDriverPackId),
    batteryMonitor: facts.batteryMonitor
  };
}
