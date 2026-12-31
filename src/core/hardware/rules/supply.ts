// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: wrong wires of a source and the findings of its report as warnings; hints (SUP-08) stay in the card. Nothing is calculated here
import type { WarningItem } from '../../../types';
import { ownSupplyAction } from '../supply-nets';
import { supplyFindingText, wiringFaultText } from '../supply-text';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const supplyRule: HardwareConstraintRule = {
  id: 'supply',
  evaluate({ board, supplies, design }: HardwareRuleContext): WarningItem[] {
    return supplies.flatMap((status) => {
      const { report, short } = status;
      const text = wiringFaultText(status);
      const wrongWires: WarningItem[] = text ? [{ critical: true, text, target: { circuitPartId: status.partId, panIfOffscreen: true } }] : [];
      // A source that is always shorted feeds nothing, so its other findings mean nothing
      if (!report || short?.isClosed) return wrongWires;
      return [...wrongWires, ...report.findings.filter((f) => f.severity !== 'hint').map((finding): WarningItem => ({
        critical: finding.severity === 'error',
        advisory: finding.severity === 'warning',
        text: supplyFindingText(board, status, report, finding),
        // A larger fuse is the way out when the fuse is the limit.
        ...(finding.id === 'SUP-05' && report.input && !report.loadLimitRef ? { quickActions: ownSupplyAction(design.active) } : {}),
        target: { ...(report.input ? { pinId: report.input.plusPin } : {}), circuitPartId: status.partId, panIfOffscreen: true }
      }))];
    });
  }
};
