// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: more voltage at 5 V or 3.3 V of the board than it takes, from a regulator or from the other rail
import type { WarningItem } from '../../../types';
import { isSourcePart } from '../../power';
import { raisedRailText } from '../supply-text';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const railVoltageRule: HardwareConstraintRule = {
  id: 'rail-voltage',
  evaluate({ raisedRails }: HardwareRuleContext): WarningItem[] {
    // What a battery or an adapter brings stands in its card, too, so the rule for these says it
    return raisedRails.filter(({ from }) => !('part' in from && isSourcePart(from.part))).map((raised): WarningItem => ({
      critical: true,
      text: raisedRailText(raised),
      target: { pinId: raised.net.boardPinIds[0], circuitPartId: raised.via.id, panIfOffscreen: true }
    }));
  }
};
