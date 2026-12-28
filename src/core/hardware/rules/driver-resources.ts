// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Constraint Rule: Driver-Pack MCU Resources, Exclusive Groups, Mutual Exclusions & Forbidden Pins
import { t, tOnboard } from '../../../i18n/index';
import type { ActiveComponentInstance, DriverSpec, WarningItem, WarningQuickAction } from '../../../types';
import { getCompDef, getDisplayLabel } from '../catalog-queries';
import { isFreePin } from '../circuit-pins';
import { getSuitableBoardPins } from '../pin-choice';
import type { HardwareConstraintRule, HardwareRuleContext } from './types';

interface ActiveDriverHit {
  readonly driver: DriverSpec;
  readonly compId: string;
  readonly label: string;
  readonly instance?: ActiveComponentInstance;
  readonly onboardId?: string;
}

function formatTimerLabel(timerId: string): string {
  const m = /^timer(\d+)$/i.exec(timerId);
  return m ? `Timer${m[1]}` : timerId;
}

function collectActiveDrivers(ctx: HardwareRuleContext): ActiveDriverHit[] {
  const pack = ctx.driverPack;
  if (!pack) return [];
  const hits: ActiveDriverHit[] = [];

  for (const inst of ctx.design.active) {
    const drv = pack.drivers.find((d) => d.componentIds.includes(inst.compId));
    if (!drv) continue;
    const def = getCompDef(inst.compId);
    hits.push({
      driver: drv,
      compId: inst.compId,
      label: def ? getDisplayLabel(def) : inst.compId,
      instance: inst
    });
  }

  for (const ob of ctx.board.onboardPeripherals) {
    if (!ctx.design.onboard[ob.id]) continue;
    const drv = pack.drivers.find((d) => d.componentIds.includes(ob.id));
    if (!drv) continue;
    hits.push({
      driver: drv,
      compId: ob.id,
      label: tOnboard(ob, 'name') || ob.name,
      onboardId: ob.id
    });
  }

  return hits;
}

function isDriverTimerApplicableToBoard(ctx: HardwareRuleContext, timerId: string): boolean {
  return Boolean(ctx.board.mcuResources?.timerPwmPins?.[timerId]?.length);
}

export const driverResourcesRule: HardwareConstraintRule = {
  id: 'driver-resources',
  evaluate(ctx: HardwareRuleContext): WarningItem[] {
    const pack = ctx.driverPack;
    if (!pack) return [];

    const activeHits = collectActiveDrivers(ctx);
    if (!activeHits.length) return [];

    const warns: WarningItem[] = [];
    const timerPwmPins = ctx.board.mcuResources?.timerPwmPins || {};
    const claimedTimers = new Map<string, ActiveDriverHit>();
    const claimedGroups = new Map<string, ActiveDriverHit>();
    const emittedPairs = new Set<string>();

    // 1. Exclusive groups & timer claims
    for (const hit of activeHits) {
      const res = hit.driver.mcuResources;
      for (const timerId of res.disablesPwmOnTimers || []) {
        if (!isDriverTimerApplicableToBoard(ctx, timerId)) continue;
        if (!claimedTimers.has(timerId)) claimedTimers.set(timerId, hit);
      }

      for (const group of res.exclusiveGroups || []) {
        // Scope AVR timer groups to boards that actually expose AVR hardware timer PWM maps
        if (/^avr-timer\d/i.test(group) && !Object.keys(timerPwmPins).length) continue;
        const prev = claimedGroups.get(group);
        if (prev && prev.driver.driverId !== hit.driver.driverId) {
          const pairKey = [prev.driver.driverId, hit.driver.driverId, group].sort().join('|');
          if (!emittedPairs.has(pairKey)) {
            emittedPairs.add(pairKey);
            warns.push({
              critical: true,
              text: t('warn.driverExclusiveGroup', {
                pack: pack.packId,
                first: prev.label,
                second: hit.label,
                group
              }),
              ...(hit.instance ? { target: { instanceId: hit.instance.instanceId, panIfOffscreen: true } } : {})
            });
          }
        } else if (!prev) {
          claimedGroups.set(group, hit);
        }
      }
    }

    // 2. Explicit mutual exclusions (driver.conflictsWith) against any active component or driver
    for (const hit of activeHits) {
      if (!hit.driver.conflictsWith.length) continue;
      // If this driver's conflicts are tied to board timers not present on the active board, skip
      const hasTimerResources = Boolean(hit.driver.mcuResources.timers?.length);
      if (hasTimerResources && !hit.driver.mcuResources.timers!.some((tm) => isDriverTimerApplicableToBoard(ctx, tm))) {
        continue;
      }

      for (const targetId of hit.driver.conflictsWith) {
        const collidingExt = ctx.design.active.find((a) => a.compId === targetId);
        const collidingOb = !collidingExt && ctx.design.onboard[targetId]
          ? ctx.board.onboardPeripherals.find((o) => o.id === targetId)
          : undefined;
        if (!collidingExt && !collidingOb) continue;

        const pairKey = [hit.compId, targetId].sort().join('|');
        if (emittedPairs.has(pairKey)) continue;
        emittedPairs.add(pairKey);

        const secondLabel = collidingExt
          ? getDisplayLabel(getCompDef(collidingExt.compId))
          : (collidingOb ? (tOnboard(collidingOb, 'name') || collidingOb.name) : targetId);

        const timerSuffix = hit.driver.mcuResources.timers?.length
          ? ` (${hit.driver.mcuResources.timers.map(formatTimerLabel).join(', ')})`
          : '';

        warns.push({
          critical: true,
          text: `${t('warn.driverConflict', {
            pack: pack.packId,
            first: hit.label,
            second: secondLabel
          })}${timerSuffix}`,
          target: collidingExt
            ? { instanceId: collidingExt.instanceId, panIfOffscreen: true }
            : (hit.instance ? { instanceId: hit.instance.instanceId, panIfOffscreen: true } : undefined)
        });
      }
    }

    // 3. Hardware timer PWM pin disable check (driven by driver.mcuResources.disablesPwmOnTimers + BoardProfile.mcuResources)
    const allBlockedTimerPins = new Set<string>();
    for (const timerId of claimedTimers.keys()) {
      for (const pin of timerPwmPins[timerId] || []) allBlockedTimerPins.add(pin);
    }
    if (ctx.board.mcu.family === 'avr' && ctx.design.onboard.onboard_buzzer) {
      for (const pin of timerPwmPins.timer2 || []) allBlockedTimerPins.add(pin);
    }

    for (const [timerId, ownerHit] of claimedTimers.entries()) {
      const affectedPins = new Set(timerPwmPins[timerId] || []);
      if (!affectedPins.size) continue;

      for (const inst of ctx.design.active) {
        const instDriver = pack.drivers.find((d) => d.componentIds.includes(inst.compId));
        if (instDriver && instDriver.mcuResources.usesAnalogWritePwm === false) continue;
        if (inst.compId === ownerHit.compId) continue;

        const def = getCompDef(inst.compId);
        if (!def) continue;
        for (const p of def.pins) {
          if (p.role !== 'PWM') continue;
          const bpId = inst.pinMap[p.id];
          if (!bpId || !affectedPins.has(bpId)) continue;

          const cands = getSuitableBoardPins(ctx.design, { spec: p, def, instanceId: inst.instanceId });
          const strictSafe = cands.find((c) => isFreePin(c) && !allBlockedTimerPins.has(c.id));
          const looseSafe = strictSafe ?? cands.find((c) => isFreePin(c) && !affectedPins.has(c.id));
          const quickActions: WarningQuickAction[] = looseSafe
            ? [{
                pinReassign: { instanceId: inst.instanceId, compPinId: p.id, newPinId: looseSafe.id },
                label: t('warn.moveToPinBtn', { pin: looseSafe.id })
              }]
            : [];

          warns.push({
            critical: true,
            text: t('warn.driverTimerPwm', {
              pack: pack.packId,
              owner: ownerHit.label,
              timer: formatTimerLabel(timerId),
              pin: bpId,
              name: getDisplayLabel(def)
            }),
            quickActions,
            target: { instanceId: inst.instanceId, pinId: bpId, panIfOffscreen: true }
          });
        }
      }
    }

    // 4. Driver-level forbidden pins per MCU
    for (const hit of activeHits) {
      if (!hit.instance || !hit.driver.pinConstraints.length) continue;
      for (const constraint of hit.driver.pinConstraints) {
        const forbidden = constraint.forbiddenPinsByMcu?.[ctx.board.mcu.id];
        if (!forbidden?.length) continue;
        const forbiddenSet = new Set(forbidden);

        for (const [, bpId] of Object.entries(hit.instance.pinMap)) {
          if (!bpId || !forbiddenSet.has(bpId)) continue;
          warns.push({
            critical: true,
            text: t('warn.driverForbiddenPin', {
              pack: pack.packId,
              name: hit.label,
              pin: bpId,
              board: ctx.board.shortName
            }),
            target: { instanceId: hit.instance.instanceId, pinId: bpId, panIfOffscreen: true }
          });
        }
      }
    }

    return warns;
  }
};
