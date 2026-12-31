// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pluggable Hardware Constraint Rule Registry & Evaluator
import type { WarningItem } from '../../../types';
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
import { pinCurrentRule } from './pin-current';
import { pinVoltageRule } from './pin-voltage';
import { railShortRule } from './rail-short';
import { railVoltageRule } from './rail-voltage';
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
  pinCurrentRule,
  pinVoltageRule,
  railShortRule,
  railVoltageRule,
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
  pinVoltageRule,
  pinCurrentRule,
  pendingPinsRule,
  usbPowerBudgetRule,
  railShortRule,
  railVoltageRule,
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
