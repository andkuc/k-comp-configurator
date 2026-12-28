// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: Driver-Pack Cardinality & Multi-Instance Limit Guard (Hardware stays profile-independent)
import { t } from '../../../i18n/index';
import type { ActiveComponentInstance, DriverSpec, WarningItem } from '../../../types';
import { getCompDef, getDisplayLabel } from '../catalog-queries';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

function findDriverForComponentInPack(
  pack: NonNullable<HardwareRuleContext['driverPack']>,
  compId: string
): DriverSpec | null {
  return pack.drivers.find((d) => d.componentIds.includes(compId)) ?? null;
}

export const driverCardinalityRule: HardwareConstraintRule = {
  id: 'driver-cardinality',
  evaluate(ctx: HardwareRuleContext): WarningItem[] {
    const pack = ctx.driverPack;
    if (!pack) return [];

    const byDriver = new Map<string, { driver: DriverSpec; instances: ActiveComponentInstance[]; onboardCount: number }>();

    for (const inst of ctx.design.active) {
      const drv = findDriverForComponentInPack(pack, inst.compId);
      if (!drv) continue;
      const bucket = byDriver.get(drv.driverId) ?? { driver: drv, instances: [], onboardCount: 0 };
      bucket.instances.push(inst);
      byDriver.set(drv.driverId, bucket);
    }

    for (const [obId, enabled] of Object.entries(ctx.design.onboard)) {
      if (!enabled) continue;
      const drv = findDriverForComponentInPack(pack, obId);
      if (!drv) continue;
      const bucket = byDriver.get(drv.driverId) ?? { driver: drv, instances: [], onboardCount: 0 };
      bucket.onboardCount += 1;
      byDriver.set(drv.driverId, bucket);
    }

    const warns: WarningItem[] = [];
    for (const { driver, instances, onboardCount } of byDriver.values()) {
      const max = driver.cardinality.maxInstances;
      if (max === null) continue;
      const total = instances.length + onboardCount;
      if (total <= max) continue;

      const overflowInst = instances[instances.length - 1] ?? instances[0];
      const def = overflowInst ? getCompDef(overflowInst.compId) : null;
      const label = def ? getDisplayLabel(def) : driver.driverId;

      warns.push({
        critical: true,
        text: t('warn.driverCardinality', {
          pack: pack.packId,
          count: total,
          name: label,
          max,
          mode: driver.cardinality.multiInstanceMode
        }),
        ...(overflowInst ? { target: { instanceId: overflowInst.instanceId, panIfOffscreen: true } } : {})
      });
    }

    return warns;
  }
};
