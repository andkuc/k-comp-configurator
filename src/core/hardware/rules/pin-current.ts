// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: a motor or a lamp straight at a signal pin that draws more than the pin can carry
import { t } from '../../../i18n/index';
import type { WarningItem } from '../../../types';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const pinCurrentRule: HardwareConstraintRule = {
  id: 'pin-current',
  evaluate({ board, pinLoads }: HardwareRuleContext): WarningItem[] {
    const max = board.mcu.pinMaxMa;
    if (max === undefined) return [];
    return pinLoads.filter(({ currentMa }) => currentMa > max).map(({ net, parts, currentMa }): WarningItem => ({
      critical: true,
      text: t('warn.pinCurrent', { pin: net.boardPinIds[0] ?? net.label, max, refs: parts.map((p) => p.refDes).join(', '), ma: currentMa }),
      target: { pinId: net.boardPinIds[0], circuitPartId: parts[0].id, panIfOffscreen: true }
    }));
  }
};
