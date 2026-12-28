// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: Strapping-Pin Boot Advisory with 1-Click Safe-GPIO Quick Fix
import { t } from '../../../i18n/index';
import type { BoardProfile, WarningItem } from '../../../types';
import { getCompDef, getDisplayLabel } from '../catalog-queries';
import { isFreePin } from '../circuit-pins';
import { getSuitableBoardPins } from '../pin-choice';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const strappingPinRule: HardwareConstraintRule = {
  id: 'strapping-pins',
  appliesTo: (board: BoardProfile) => Boolean(board.capabilities.strappingPins?.length),
  evaluate(ctx: HardwareRuleContext): WarningItem[] {
    const strappingSet = new Set(ctx.board.capabilities.strappingPins || []);
    if (!strappingSet.size) return [];

    const warns: WarningItem[] = [];
    for (const inst of ctx.design.active) {
      const def = getCompDef(inst.compId);
      if (!def) continue;
      for (const p of def.pins) {
        const bpId = inst.pinMap[p.id];
        if (bpId && strappingSet.has(bpId)) {
          const safeCand = getSuitableBoardPins(ctx.design, { spec: p, def, instanceId: inst.instanceId })
            .find((c) => isFreePin(c) && !c.strapping && !c.isDefaultI2c);
          warns.push({
            critical: false,
            advisory: true,
            text: t('warn.strappingPin', { pin: bpId, name: getDisplayLabel(def) }),
            quickActions: safeCand ? [{
              pinReassign: { instanceId: inst.instanceId, compPinId: p.id, newPinId: safeCand.id },
              label: t('warn.moveToPinBtn', { pin: safeCand.id })
            }] : [],
            target: { instanceId: inst.instanceId, pinId: bpId, panIfOffscreen: true }
          });
        }
      }
    }
    return warns;
  }
};
