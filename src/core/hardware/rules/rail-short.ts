// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: 5 V, 3.3 V, VIN or the jack joined with GND, on a board that may well run on USB
import { t } from '../../../i18n/index';
import type { SupplyStatus, WarningItem } from '../../../types';
import type { RailShort } from '../../power';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

/** Whether the warning about a battery or an adapter names the same parts already. */
const isNamedFor = ({ short: ofSource }: SupplyStatus, short: RailShort): boolean =>
  ofSource !== undefined && (ofSource.isClosed || !short.isClosed) && short.refs.every((ref) => ofSource.refs.includes(ref));

export const railShortRule: HardwareConstraintRule = {
  id: 'rail-short',
  evaluate({ railShorts, supplies }: HardwareRuleContext): WarningItem[] {
    return railShorts.filter((short) => !supplies.some((status) => isNamedFor(status, short))).map((short): WarningItem => ({
      critical: true,
      text: t(short.isClosed ? 'warn.railShort' : 'warn.railShortSwitch', { parts: short.refs.join(', '), rail: short.net.label }),
      target: { pinId: short.net.boardPinIds[0], circuitPartId: short.via.id, panIfOffscreen: true }
    }));
  }
};
