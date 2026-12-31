// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Designs that have nothing to do with the project in the store: calculations, rules and views take them as they are (#54 C3).
import { boardOf } from '../../boards';
import { deriveWorkspace } from '../../core/derive-workspace';
import { applyPlannedInstance, evaluateConstraintRules, listModulePinIds, planComponentInstance, type HardwareConstraintRule } from '../../core/hardware';
import { listPinLoads, listPinVoltages, listRailShorts, listRaisedRails } from '../../core/power';
import type { DerivedWorkspace, Design, DriverPackCore, EditableInstance, WarningItem } from '../../types';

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

/** The same with modules, each on the pins the app picks. One that finds no place is left out. */
export function designWith(boardId: string, over: Partial<Design> = {}, compIds: ReadonlyArray<string> = []): Design {
  const active: EditableInstance[] = [];
  const design = { ...emptyDesign(boardId, over), active, nextInst: 1 };
  for (const compId of compIds) {
    const plan = planComponentInstance(design, compId);
    if (!plan.blockedReason) applyPlannedInstance(design, plan);
  }
  return design;
}

/** What the app shows for a board with nothing on it. */
export const deriveEmpty = (boardId: string): DerivedWorkspace => deriveWorkspace(emptyDesign(boardId));

/** The warnings of these rules alone, with a driver pack of the test's choice. */
export const warningsOf = (design: Design, rules: ReadonlyArray<HardwareConstraintRule>, driverPack: DriverPackCore | null = null): WarningItem[] =>
  evaluateConstraintRules({
    ...deriveWorkspace(design),
    design,
    driverPack,
    pinLoads: listPinLoads(boardOf(design), design.circuit),
    pinVoltages: listPinVoltages(boardOf(design), design.circuit),
    railShorts: listRailShorts(boardOf(design), design.circuit),
    raisedRails: listRaisedRails(boardOf(design), design.circuit, listModulePinIds(design))
  }, rules);
