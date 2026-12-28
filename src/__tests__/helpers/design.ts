// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Designs that have nothing to do with the project in the store: calculations, rules and views take them as they are (#54 C3).
import { boardOf } from '../../boards';
import { deriveWorkspace } from '../../core/derive-workspace';
import { evaluateConstraintRules, type HardwareConstraintRule } from '../../core/hardware';
import type { DerivedWorkspace, Design, DriverPackCore, WarningItem } from '../../types';

/** Nothing but the board, with the breadboard carrier the board starts with. */
export function emptyDesign(boardId: string, over: Partial<Design> = {}): Design {
  const board = boardOf({ boardId });
  return {
    boardId: board.id,
    codeProfile: board.defaultCodeProfile,
    carrierEnabled: Boolean(board.carrier?.defaultEnabled),
    powerRailMode: 'smart',
    onboard: {},
    onboardVariants: {},
    active: [],
    codeBlocks: [],
    circuit: null,
    shield: null,
    ...over
  };
}

/** What the app shows for a board with nothing on it. */
export const deriveEmpty = (boardId: string): DerivedWorkspace => deriveWorkspace(emptyDesign(boardId));

/** The warnings of these rules alone, with a driver pack of the test's choice. */
export const warningsOf = (design: Design, rules: ReadonlyArray<HardwareConstraintRule>, driverPack: DriverPackCore | null = null): WarningItem[] =>
  evaluateConstraintRules({ ...deriveWorkspace(design), design, driverPack }, rules);
