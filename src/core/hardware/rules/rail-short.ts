// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: 5 V, 3.3 V, VIN or the jack joined with GND, or 5 V joined with 3.3 V, on a board that may well run on USB
import { t } from '../../../i18n/index';
import type { SupplyStatus, WarningItem } from '../../../types';
import { isSupplyNetId } from '../../board-nets';
import type { RailShort } from '../../power';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

function textKey({ to, isClosed }: RailShort): string {
  if (isSupplyNetId(to.id)) return isClosed ? 'warn.railsJoined' : 'warn.railsJoinedSwitch';
  return isClosed ? 'warn.railShort' : 'warn.railShortSwitch';
}

/** Whether the warning about a battery or an adapter names the same parts already. */
const isNamedFor = ({ short: ofSource }: SupplyStatus, short: RailShort): boolean =>
  ofSource !== undefined && (ofSource.isClosed || !short.isClosed) && short.refs.every((ref) => ofSource.refs.includes(ref));

export const railShortRule: HardwareConstraintRule = {
  id: 'rail-short',
  evaluate({ railShorts, supplies }: HardwareRuleContext): WarningItem[] {
    return railShorts.filter((short) => !supplies.some((status) => isNamedFor(status, short))).map((short): WarningItem => ({
      critical: true,
      text: t(textKey(short), { parts: short.refs.join(', '), from: short.from.label, to: short.to.label }),
      target: { pinId: short.from.boardPinIds[0], circuitPartId: short.via.id, panIfOffscreen: true }
    }));
  }
};
