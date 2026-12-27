// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: findings of the supply report as warnings; hints (SUP-08) stay in the card. Nothing is calculated here
import type { WarningItem } from '../../../types';
import { supplyFindingText } from '../supply-text';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const supplyRule: HardwareConstraintRule = {
  id: 'supply',
  evaluate({ board, supplies }: HardwareRuleContext): WarningItem[] {
    return (supplies ?? []).flatMap((status) => {
      const { report } = status;
      if (!report) return [];
      return report.findings.filter((f) => f.severity !== 'hint').map((finding): WarningItem => ({
        critical: finding.severity === 'error',
        advisory: finding.severity === 'warning',
        text: supplyFindingText(board, status, report, finding),
        target: { pinId: report.input.plusPin, circuitPartId: status.partId, panIfOffscreen: true }
      }));
    });
  }
};
