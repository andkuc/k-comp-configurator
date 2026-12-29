// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rules: Pending/Unassigned Pins (Action Required) & 5V USB Power Budget Check
import { t } from '../../../i18n/index';
import type { ActiveComponentInstance, WarningItem, WarningQuickAction } from '../../../types';
import { boardCurrentOf } from '../../power';
import { getCompDef, getDisplayLabel } from '../catalog-queries';
import { ownSupplyAction } from '../supply-nets';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

export const pendingPinsRule: HardwareConstraintRule = {
  id: 'pending-unassigned-pins',
  evaluate({ pendingPins }: HardwareRuleContext): WarningItem[] {
    const warns: WarningItem[] = [];
    for (const { instanceId, compId, pinId, allowedTypes, eligibleOnboard } of pendingPins) {
      const seenOb = new Set<string>();
      const quickBtns: WarningQuickAction[] = [];
      for (const c of eligibleOnboard) {
        if (!c.onboardBy || seenOb.has(c.onboardBy.onboardId)) continue;
        seenOb.add(c.onboardBy.onboardId);
        quickBtns.push({
          onboardId: c.onboardBy.onboardId,
          label: `${c.onboardBy.name}${c.onboardBy.dip ? ' (S1-' + c.onboardBy.dip + ')' : ''} → ${c.id}`
        });
      }
      const firstElig = eligibleOnboard[0];
      warns.push({
        critical: true,
        actionNeeded: true,
        text: t('warn.actionNeeded', { name: getDisplayLabel(getCompDef(compId)), pin: pinId, caps: allowedTypes.join('/') }),
        quickActions: quickBtns.slice(0, 4),
        target: {
          instanceId,
          pinId: firstElig ? firstElig.id : null,
          dipNum: firstElig && firstElig.onboardBy ? firstElig.onboardBy.dip : null,
          panIfOffscreen: true
        }
      });
    }
    return warns;
  }
};

export const usbPowerBudgetRule: HardwareConstraintRule = {
  id: 'usb-power-budget',
  evaluate(ctx: HardwareRuleContext): WarningItem[] {
    // A source at an input of the board replaces USB, and its own limits are checked by the supply rule.
    if (ctx.supplies.some((s) => s.report?.input)) return [];
    const cur = ctx.usbCurrent;
    const maxMa = ctx.board.electrical.usbMaxMa;
    if (cur.total < Math.round(maxMa * 0.9)) return [];

    let topInst: ActiveComponentInstance | null = null;
    let topMa = -1;
    for (const inst of ctx.design.active) {
      const def = getCompDef(inst.compId);
      const m = def ? boardCurrentOf(def, inst) : 0;
      if (m > topMa) {
        topMa = m;
        topInst = inst;
      }
    }
    return [{
      critical: true,
      text: t('warn.usbPower', { total: cur.total, max: maxMa }),
      quickActions: ownSupplyAction(ctx.design.active),
      target: topInst ? { instanceId: topInst.instanceId, panIfOffscreen: true } : null
    }];
  }
};
