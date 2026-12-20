// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workbench Hardware Mutations (Add/Remove/Rewire Modules, Optional Pins, I2C Address & Dual Power Rails)
import { state, isMobileViewport, loadComponentSvg, getActiveOnboardDefs } from '../state';
import { t, tComp, tOnboard, tDipName } from '../../i18n/index';
import { getActiveBoard, getNextOnboardVariantId, getOnboardDipIds } from '../../boards';
import { appBus, type ToastOptions } from '../../store/bus';
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec, PowerRailChoice } from '../../types';
import {
  getCompDef,
  getDisplayLabel,
  getEffectiveMaxPerDesign,
  getPrimaryPowerPin,
  isOptionalPin,
  isRequiredPin,
  moduleSupportsDualPower
} from './catalog-queries';
import {
  autoConnectPendingPins,
  getExternalPinClaims,
  getPrimarySharedPinForRole,
  getSuitableBoardPins,
  pickBestSharedPin,
  rebalanceOverflowPowerPins
} from './pin-allocator';
import {
  applyI2cConfigPinForAddress,
  applyPlannedInstance,
  getAddBlockedReason,
  planComponentInstance,
  type ComponentInstancePlan,
  type PlacementOptions,
  type PlanBlockedReason,
  type PlanComponentOptions,
  type PlannedComponentInstance
} from './instance-planner';

export interface AddComponentOptions extends PlanComponentOptions {
  skipUndo?: boolean;
}

export interface CommitInstanceOptions extends PlacementOptions {
  skipUndo?: boolean;
}

export interface PowerRailModeOptions {
  skipUndo?: boolean;
  silent?: boolean;
}

function notifyToast(msg: string, opts: ToastOptions | null = null): void {
  appBus.emit('ui:toast', { msg, opts });
}

export function setPowerRailMode(mode: 'smart' | 'rail', opts: PowerRailModeOptions = {}): void {
  const nextMode: 'smart' | 'rail' = mode === 'rail' ? 'rail' : 'smart';
  if (!opts.skipUndo) appBus.emit('history:push');
  state.powerRailMode = nextMode;
  const board = getActiveBoard();

  if (board.breadboard) {
    for (const inst of state.active) {
      const def = getCompDef(inst.compId);
      if (!def || def.onboardWirelessSlot) continue;
      if (!inst.attachments) inst.attachments = {};
      for (const p of def.pins) {
        if (!isRequiredPin(p)) continue;
        if (p.role !== 'GND' && p.role !== 'POWER_5V' && p.role !== 'POWER_3V3' && p.role !== 'RESET') continue;
        if (nextMode === 'rail') {
          const primaryPin = getPrimarySharedPinForRole(p.role, p.defaultPin || null);
          if (primaryPin) {
            inst.pinMap[p.id] = primaryPin;
            inst.attachments[p.id] = { kind: 'board-breadboard', forceRail: true };
          }
        } else {
          delete inst.attachments[p.id];
        }
      }
    }
    if (nextMode === 'smart') {
      rebalanceOverflowPowerPins();
    }
  }
  if (!opts.silent) {
    appBus.emit('workspace:recompute');
  }
}

function notifyAddBlocked(compId: string, def: ComponentDef, reason: PlanBlockedReason): void {
  if (reason === 'max-per-design') {
    const existing = state.active.find((a) => a.compId === compId);
    if (existing) {
      state.focusedId = existing.instanceId;
      appBus.emit('workspace:recompute');
    }
    const eff = getEffectiveMaxPerDesign(compId);
    const why = eff.limitedByDriver && eff.packId && eff.driverMax !== null
      ? t('toast.driverLimitReason', {
          pack: eff.packId,
          max: eff.driverMax,
          mode: eff.multiInstanceMode || 'singleton'
        })
      : (tComp(def, 'maxReason') || t('toast.hardwareLimit'));
    notifyToast(t('toast.maxComp', {
      max: eff.max,
      name: getDisplayLabel(def),
      reason: why
    }));
  } else if (reason === 'slot-unsupported') {
    notifyToast(t('toast.slotUnsupported', { name: getDisplayLabel(def), board: getActiveBoard().shortName }));
  }
}

function announceAddedInstance(
  def: ComponentDef,
  inst: ActiveComponentInstance,
  unassignedPins: readonly ComponentPinSpec[],
  skipUndo: boolean
): void {
  const board = getActiveBoard();
  const i2cHeaderCount = inst.i2cHeader ? state.active.filter((a) => a.i2cHeader === inst.i2cHeader).length : 0;
  if (unassignedPins.length) {
    const needLbl = unassignedPins.map((p) => `${p.id} (${(p.allowedTypes || ['IO']).join('/')})`).join(', ');
    notifyToast(t('toast.actionNeededAdd', { name: getDisplayLabel(def), pins: needLbl }));
    if (isMobileViewport() && state.mobileView !== 'board') state.needsMobileFit = true;
  } else if (board.capabilities.hasBreadboard && i2cHeaderCount >= 2 && !skipUndo) {
    notifyToast(t('toast.i2cExpanded', { header: inst.i2cHeader }));
    if (isMobileViewport() && state.mobileView !== 'board') state.needsMobileFit = true;
  } else if (isMobileViewport() && state.mobileView !== 'board') {
    state.needsMobileFit = true;
    notifyToast(t('toast.addedMobile', { name: getDisplayLabel(def) }));
  }
  appBus.emit('workspace:recompute');
  if (!skipUndo) {
    appBus.emit('target:flash', { instanceId: inst.instanceId, panIfOffscreen: true });
  }
}

/** Commits a plan from `planComponentInstance()` to the live design (one undo step unless `skipUndo`). */
export function commitPlannedInstance(
  planned: PlannedComponentInstance,
  opts: CommitInstanceOptions = {}
): ActiveComponentInstance {
  if (!opts.skipUndo) appBus.emit('history:push');
  return applyPlannedInstance(state, planned, opts);
}

/** Adds a module immediately (catalog quick add, presets, project loading, share links): plan + commit. */
export async function addComponent(compId: string, opts: AddComponentOptions = {}): Promise<void> {
  const def = getCompDef(compId);
  if (!def) return;
  const blockedReason = getAddBlockedReason(compId);
  if (blockedReason) {
    notifyAddBlocked(compId, def, blockedReason);
    return;
  }

  // Undo snapshot before the SVG load, then plan against the design as it is after the await.
  if (!opts.skipUndo) appBus.emit('history:push');
  await loadComponentSvg(def.svgFile);
  const plan = planComponentInstance(state, compId, opts);
  if (plan.blockedReason) return;
  const inst = commitPlannedInstance(plan, { skipUndo: true });
  announceAddedInstance(def, inst, plan.unassignedPins, Boolean(opts.skipUndo));
}

/** Plans a module for click-to-place against the live design (pure: no state change, no toasts). */
export function planModulePlacement(compId: string): ComponentInstancePlan {
  return planComponentInstance(state, compId);
}

/** Loads the module art for the placement ghost, then plans the instance. */
export async function prepareModulePlacement(compId: string): Promise<ComponentInstancePlan> {
  const def = getCompDef(compId);
  if (def && !getAddBlockedReason(compId)) await loadComponentSvg(def.svgFile);
  return planModulePlacement(compId);
}

/** Commits a click-to-place plan (one undo step) with the same toasts, recompute and flash as `addComponent()`. */
export function placePlannedComponent(planned: PlannedComponentInstance, placement: PlacementOptions = {}): ActiveComponentInstance | null {
  const def = getCompDef(planned.draft.compId);
  if (!def) return null;
  const inst = commitPlannedInstance(planned, placement);
  announceAddedInstance(def, inst, planned.unassignedPins, false);
  return inst;
}

export function activateOptionalPin(
  instanceId: string,
  compPinId: string,
  targetBoardPinId: string | null = null
): boolean {
  const board = getActiveBoard();
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  if (!inst || !def) return false;
  const pSpec = def.pins.find((p) => p.id === compPinId);
  if (!pSpec || !isOptionalPin(pSpec)) return false;

  let chosenPin = targetBoardPinId && board.pins[targetBoardPinId] ? targetBoardPinId : null;
  if (!chosenPin) {
    const cands = getSuitableBoardPins(pSpec, inst.instanceId, pSpec.id, def);
    const freePin = cands.find((c) => !c.takenBy && !c.onboardBy);
    chosenPin = freePin ? freePin.id : null;
  }

  if (!chosenPin) {
    notifyToast(t('toast.optPinNoFree', { comp: getDisplayLabel(def), pin: compPinId }));
    return false;
  }

  appBus.emit('history:push');
  inst.pinMap[compPinId] = chosenPin;
  if (inst.attachments?.[compPinId]) delete inst.attachments[compPinId];
  notifyToast(t('toast.optPinActivated', {
    comp: getDisplayLabel(def),
    pin: compPinId,
    dest: board.pins[chosenPin]?.label || chosenPin
  }));
  appBus.emit('workspace:recompute');
  appBus.emit('target:flash', { instanceId, pinId: chosenPin, panIfOffscreen: true });
  return true;
}

export function deactivateOptionalPin(instanceId: string, compPinId: string): boolean {
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  if (!inst || !def) return false;
  const pSpec = def.pins.find((p) => p.id === compPinId);
  if (!pSpec || !isOptionalPin(pSpec) || !inst.pinMap[compPinId]) return false;

  appBus.emit('history:push');
  delete inst.pinMap[compPinId];
  if (inst.attachments?.[compPinId]) delete inst.attachments[compPinId];
  autoConnectPendingPins();
  notifyToast(t('toast.optPinDeactivated', { comp: getDisplayLabel(def), pin: compPinId }));
  appBus.emit('workspace:recompute');
  return true;
}

export function setInstancePowerRail(instanceId: string, rail: PowerRailChoice): boolean {
  const board = getActiveBoard();
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  if (!inst || !def || !moduleSupportsDualPower(def)) return false;

  const pwrPin = getPrimaryPowerPin(def);
  if (!pwrPin) return false;

  let targetPin: string | null = null;
  if (rail === '3V3') {
    targetPin = pickBestSharedPin('POWER_3V3', null, null, inst.instanceId, pwrPin.id);
  } else {
    // On K-Comp V2 I2C modules, prefer restoring the assigned I2C header's 5V VCC pin cleanly
    if (pwrPin.role === 'I2C_VCC' && inst.i2cHeader && board.i2cHeaders[inst.i2cHeader]?.VCC) {
      const hdrVcc = board.i2cHeaders[inst.i2cHeader].VCC;
      if (board.pins[hdrVcc]?.caps?.includes('5V')) {
        targetPin = hdrVcc;
      }
    }
    if (!targetPin) {
      targetPin = pickBestSharedPin('POWER_5V', null, null, inst.instanceId, pwrPin.id);
    }
  }
  if (!targetPin) return false;

  appBus.emit('history:push');
  inst.pinMap[pwrPin.id] = targetPin;
  if (inst.attachments?.[pwrPin.id]) {
    delete inst.attachments[pwrPin.id];
  }
  notifyToast(t('toast.powerRailSwitched', {
    comp: getDisplayLabel(def),
    rail: rail === '3V3' ? '3.3V' : '5V'
  }));
  appBus.emit('workspace:recompute');
  appBus.emit('target:flash', { instanceId, pinId: targetPin, panIfOffscreen: true });
  return true;
}

export function setInstanceI2CAddress(instanceId: string, addr: string): boolean {
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  if (!inst || !def || !def.i2cAddrOptions?.length) return false;

  const opt = def.i2cAddrOptions.find((o) => o.addr.toLowerCase() === addr.toLowerCase());
  if (!opt) return false;

  appBus.emit('history:push');
  inst.i2cAddrOverride = opt.addr === def.i2cAddr ? null : opt.addr;
  applyI2cConfigPinForAddress(inst, opt.addr);
  notifyToast(t('toast.i2cAddrChanged', { comp: getDisplayLabel(def), addr: opt.addr }));
  appBus.emit('workspace:recompute');
  return true;
}

export function removeComponent(instanceId: string): void {
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  const removedName = def ? getDisplayLabel(def) : '';
  appBus.emit('history:push');
  state.active = state.active.filter((i) => i.instanceId !== instanceId);
  if (state.focusedId === instanceId) state.focusedId = null;
  rebalanceOverflowPowerPins();
  const autoConn = autoConnectPendingPins();
  const msg = autoConn.length
    ? t('toast.autoConnected', { list: autoConn.join(', ') })
    : (removedName ? t('toast.removedComp', { name: removedName }) : t('toast.removedGeneric'));
  notifyToast(msg, { actionLabel: t('toast.undoBtn'), onAction: () => appBus.emit('history:undo') });
  appBus.emit('workspace:recompute');
}

export function reassignComponentPin(instanceId: string, compPinId: string, newPinId: string): boolean {
  const board = getActiveBoard();
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = inst ? getCompDef(inst.compId) : null;
  if (!inst || !def || !board.pins[newPinId]) return false;

  appBus.emit('history:push');
  inst.pinMap[compPinId] = newPinId;
  if (inst.attachments && inst.attachments[compPinId]) {
    delete inst.attachments[compPinId];
  }
  if (inst.wireWaypoints && inst.wireWaypoints[compPinId]) {
    delete inst.wireWaypoints[compPinId];
  }
  autoConnectPendingPins();
  notifyToast(t('toast.rewired', {
    comp: getDisplayLabel(def),
    pin: compPinId,
    dest: board.pins[newPinId].label || newPinId
  }));
  appBus.emit('workspace:recompute');
  appBus.emit('target:flash', { instanceId, pinId: newPinId, panIfOffscreen: true });
  return true;
}

export function toggleDipSwitch(dipNum: number): void {
  const board = getActiveBoard();
  const dip = (board.dipSwitches || []).find((d) => d.id === dipNum);
  if (!dip) return;
  if (dip.lockedOn) {
    notifyToast(t('toast.dipAutoResetLocked'));
    return;
  }

  const extClaims = getExternalPinClaims();
  const ob = dip.onboardId ? getActiveOnboardDefs().find((o) => o.id === dip.onboardId) : null;
  if (ob?.isWirelessSlot) {
    const hasWirelessComp = state.active.some((i) => getCompDef(i.compId)?.onboardWirelessSlot);
    if (hasWirelessComp) {
      notifyToast(t('toast.dipWirelessLocked'));
      return;
    }
    const blockedPin = (ob.pins || []).find((p) => Boolean(extClaims[p.pinId]));
    if (blockedPin) {
      notifyToast(t('toast.dipWirelessExternal', { who: extClaims[blockedPin.pinId].compName }));
      return;
    }
    appBus.emit('history:push');
    state.onboard[ob.id] = !state.onboard[ob.id];
    const autoConn = !state.onboard[ob.id] ? autoConnectPendingPins() : [];
    if (autoConn.length) notifyToast(t('toast.autoConnected', { list: autoConn.join(', ') }));
    appBus.emit('workspace:recompute');
    return;
  }

  if (extClaims[dip.pin]) {
    notifyToast(t('toast.dipPinExternal', { pin: dip.pin, who: extClaims[dip.pin].compName, name: tDipName(dip) }));
    return;
  }
  if (dip.onboardId && state.onboard[dip.onboardId] !== undefined) {
    appBus.emit('history:push');
    state.onboard[dip.onboardId] = !state.onboard[dip.onboardId];
    const autoConn = !state.onboard[dip.onboardId] ? autoConnectPendingPins() : [];
    if (autoConn.length) notifyToast(t('toast.autoConnected', { list: autoConn.join(', ') }));
    appBus.emit('workspace:recompute');
  }
}

export function toggleOnboardComponent(obId: string): void {
  const board = getActiveBoard();
  const ob = getActiveOnboardDefs().find((o) => o.id === obId);
  if (!ob) return;
  const dipIds = getOnboardDipIds(ob);
  if (dipIds.length > 0 && board.capabilities.hasDipSwitches) {
    toggleDipSwitch(dipIds[0]);
    return;
  }

  if (!state.onboard[obId] && Array.isArray(ob.pins)) {
    const extClaims = getExternalPinClaims();
    for (const p of ob.pins) {
      if (extClaims[p.pinId]) {
        notifyToast(t('toast.dipPinExternal', { pin: p.pinId, who: extClaims[p.pinId].compName, name: tOnboard(ob, 'name') }));
        return;
      }
    }
  }

  appBus.emit('history:push');
  state.onboard[obId] = !state.onboard[obId];
  const autoConn = !state.onboard[obId] ? autoConnectPendingPins() : [];
  if (autoConn.length) notifyToast(t('toast.autoConnected', { list: autoConn.join(', ') }));
  appBus.emit('workspace:recompute');
}

export function cycleOnboardVariant(obId: string): void {
  const ob = getActiveOnboardDefs().find((o) => o.id === obId);
  if (!ob) return;
  const nextId = getNextOnboardVariantId(ob, state.onboardVariants);
  if (!nextId) return;
  appBus.emit('history:push');
  state.onboardVariants[ob.id] = nextId;
  appBus.emit('workspace:recompute');
}
