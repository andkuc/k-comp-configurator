// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: Driver-Pack Runtime Loop Cadence & Blocking-Call Conflict Advisory
import { t, tOnboard } from '../../../i18n/index';
import type { ActiveComponentInstance, DriverSpec, WarningItem } from '../../../types';
import { getCompDef, getDisplayLabel } from '../catalog-queries';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

interface ActiveDriverRef {
  readonly driver: DriverSpec;
  readonly label: string;
  readonly instance?: ActiveComponentInstance;
  readonly onboardId?: string;
}

function getEffectiveMaxBlockingMs(driver: DriverSpec): number {
  let maxMs = driver.loopContract.maxBlockingMs ?? 0;
  for (const fn of driver.api.functions) {
    if (fn.phase === 'init') continue;
    if (fn.blocking && typeof fn.maxBlockingMs === 'number' && fn.maxBlockingMs > maxMs) {
      maxMs = fn.maxBlockingMs;
    }
  }
  return maxMs;
}

export const driverLoopCadenceRule: HardwareConstraintRule = {
  id: 'driver-loop-cadence',
  evaluate(ctx: HardwareRuleContext): WarningItem[] {
    const pack = ctx.driverPack;
    if (!pack) return [];

    const activeRefs: ActiveDriverRef[] = [];
    const seenDriverIds = new Set<string>();

    for (const inst of ctx.design.active) {
      const drv = pack.drivers.find((d) => d.componentIds.includes(inst.compId));
      if (!drv || seenDriverIds.has(drv.driverId)) continue;
      seenDriverIds.add(drv.driverId);
      const def = getCompDef(inst.compId);
      activeRefs.push({
        driver: drv,
        label: def ? getDisplayLabel(def) : inst.compId,
        instance: inst
      });
    }

    for (const ob of ctx.board.onboardPeripherals) {
      if (!ctx.design.onboard[ob.id]) continue;
      const drv = pack.drivers.find((d) => d.componentIds.includes(ob.id));
      if (!drv || seenDriverIds.has(drv.driverId)) continue;
      seenDriverIds.add(drv.driverId);
      activeRefs.push({
        driver: drv,
        label: tOnboard(ctx.board, ob, 'name'),
        onboardId: ob.id
      });
    }

    const sensitiveDrivers = activeRefs.filter(
      (r) => r.driver.loopContract.delaySensitive && r.driver.loopContract.required && r.driver.loopContract.updateFn
    );
    if (!sensitiveDrivers.length) return [];

    const warns: WarningItem[] = [];
    for (const blocker of activeRefs) {
      const blockMs = getEffectiveMaxBlockingMs(blocker.driver);
      const isBlocking = blocker.driver.loopContract.blocking || blockMs > 0;
      if (!isBlocking || blockMs <= 0) continue;

      for (const sensitive of sensitiveDrivers) {
        if (blocker.driver.driverId === sensitive.driver.driverId) continue;
        const periodMs = sensitive.driver.loopContract.maxPeriodMs ?? 50;
        if (blockMs <= periodMs) continue;

        warns.push({
          critical: false,
          advisory: true,
          text: t('warn.driverLoopBlocking', {
            pack: pack.packId,
            blocker: blocker.label,
            blockMs,
            sensitive: sensitive.label,
            updateFn: sensitive.driver.loopContract.updateFn || 'update()',
            periodMs
          }),
          target: blocker.instance
            ? { instanceId: blocker.instance.instanceId, panIfOffscreen: true }
            : (sensitive.onboardId ? { onboardId: sensitive.onboardId, panIfOffscreen: true } : undefined)
        });
      }
    }

    return warns;
  }
};
