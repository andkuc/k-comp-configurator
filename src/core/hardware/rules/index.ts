// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pluggable Hardware Constraint Rule Registry & Evaluator
import { state } from '../../state';
import { getActiveBoard } from '../../../boards';
import { getDriverPackForProfile } from '../../../catalog';
import { normalizeCodeProfile } from '../../code-profiles';
import type { WarningItem } from '../../../types';
import { getExternalPinClaims } from '../pin-allocator';
import { computeSupplies } from '../resources';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';
import { i2cCollisionRule } from './i2c-collision';
import { dcMotorDriverRule, onboardPeripheralConflictRule, wirelessSlotRule } from './onboard-conflict';
import { uartConstraintRule } from './uart';
import { logicLevel3v3Rule } from './voltage-level';
import { strappingPinRule } from './strapping';
import { adc2WifiConflictRule } from './adc2-wifi';
import { pendingPinsRule, usbPowerBudgetRule } from './pending-and-power';
import { avrHardwareTimerRule } from './avr-timers';
import { driverCardinalityRule } from './driver-cardinality';
import { driverResourcesRule } from './driver-resources';
import { driverLoopCadenceRule } from './driver-loop-cadence';
import { supplyRule } from './supply';

export type { HardwareConstraintRule, HardwareRuleContext } from './types';
export {
  i2cCollisionRule,
  wirelessSlotRule,
  dcMotorDriverRule,
  onboardPeripheralConflictRule,
  uartConstraintRule,
  logicLevel3v3Rule,
  strappingPinRule,
  adc2WifiConflictRule,
  pendingPinsRule,
  usbPowerBudgetRule,
  avrHardwareTimerRule,
  driverCardinalityRule,
  driverResourcesRule,
  driverLoopCadenceRule,
  supplyRule
};

export const DEFAULT_CONSTRAINT_RULES: ReadonlyArray<HardwareConstraintRule> = [
  i2cCollisionRule,
  wirelessSlotRule,
  dcMotorDriverRule,
  onboardPeripheralConflictRule,
  uartConstraintRule,
  logicLevel3v3Rule,
  strappingPinRule,
  adc2WifiConflictRule,
  avrHardwareTimerRule,
  driverCardinalityRule,
  driverResourcesRule,
  driverLoopCadenceRule,
  pendingPinsRule,
  usbPowerBudgetRule,
  supplyRule
];

export function evaluateConstraintRules(
  ctx: HardwareRuleContext,
  rules: ReadonlyArray<HardwareConstraintRule> = DEFAULT_CONSTRAINT_RULES
): WarningItem[] {
  const warns: WarningItem[] = [];
  for (const rule of rules) {
    if (rule.appliesTo && !rule.appliesTo(ctx.board)) continue;
    const hits = rule.evaluate(ctx);
    if (hits.length) warns.push(...hits);
  }
  return warns;
}

export function computeCriticalWarnings(
  rules: ReadonlyArray<HardwareConstraintRule> = DEFAULT_CONSTRAINT_RULES
): WarningItem[] {
  const board = getActiveBoard();
  const codeProfileId = normalizeCodeProfile(state.codeProfile, board);
  const driverPack = getDriverPackForProfile(codeProfileId, board.mcu, board.defaultDriverPackId);
  const ctx: HardwareRuleContext = {
    board,
    active: state.active,
    onboard: state.onboard,
    extClaims: getExternalPinClaims(),
    codeProfileId,
    driverPack,
    supplies: computeSupplies()
  };
  return evaluateConstraintRules(ctx, rules);
}
