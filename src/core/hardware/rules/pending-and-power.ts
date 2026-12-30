// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rules: Pending/Unassigned Pins (Action Required) & 5V USB Power Budget Check
import { t } from '../../../i18n/index';
import type { WarningItem, WarningQuickAction } from '../../../types';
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

    // The largest one is where a supply of its own helps most
    const largest = cur.lines.filter((l) => l.target).sort((a, b) => b.amount - a.amount)[0];
    const isAtConnector = Boolean(largest?.target?.circuitPartId);
    return [{
      critical: true,
      text: t(isAtConnector ? 'warn.usbPowerLoad' : 'warn.usbPower', { total: cur.total, max: maxMa, name: largest?.label ?? '', ma: largest?.amount ?? 0 }),
      quickActions: ownSupplyAction(ctx.design.active),
      target: largest ? { ...largest.target, panIfOffscreen: true } : null
    }];
  }
};
