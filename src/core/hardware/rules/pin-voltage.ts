// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: more voltage at a signal pin than the chip is made for, from a battery, an adapter, a regulator or 5 V on a 3.3 V board
import { t } from '../../../i18n/index';
import type { WarningItem } from '../../../types';
import { pinLimitV, readSupplySource, type PinVoltage } from '../../power';
import { formatNumber, formatVolts, sourceLabel } from '../supply-text';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

/** `BT1 (6× AA)`, `U1 (LM7805)` or `+5V`. */
function originLabel(from: PinVoltage['from']): string {
  if ('rail' in from) return from.rail.label;
  const source = readSupplySource(from.part)?.source;
  return `${from.part.refDes} (${source ? sourceLabel(source) : from.part.valueLabel})`;
}

export const pinVoltageRule: HardwareConstraintRule = {
  id: 'pin-voltage',
  evaluate({ board, pinVoltages, supplies }: HardwareRuleContext): WarningItem[] {
    // The divider of a battery measurement has a finding of its own, SUP-09, which says how to change it.
    const isMeasured = ({ net, from }: PinVoltage): boolean =>
      'part' in from && supplies.some(({ partId, monitor }) => partId === from.part.id && monitor && net.boardPinIds.includes(monitor.pinId));
    return pinVoltages.filter((v) => v.volts > pinLimitV(board) && !isMeasured(v)).map(({ net, volts, from, via }): WarningItem => ({
      critical: true,
      text: t('rail' in from ? 'warn.pinVoltageRail' : 'warn.pinVoltage', {
        pin: net.boardPinIds[0] ?? net.label,
        logic: formatNumber(board.electrical.logicVoltage, 0, 1),
        volts: formatVolts(volts),
        from: originLabel(from)
      }),
      target: { pinId: net.boardPinIds[0], circuitPartId: via.id, panIfOffscreen: true }
    }));
  }
};
