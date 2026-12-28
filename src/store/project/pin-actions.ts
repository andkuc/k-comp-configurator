// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Modules: pins, wires, supply and bus address
import { getActiveBoard } from '../../boards';
import {
  applyI2cConfigPinForAddress, applyI2CHeaderMapping, autoConnectPendingPins, clearSupplyNet, getCompDef, getDisplayLabel, getPrimaryPowerPin,
  getPrimarySharedPinForRole, getSuitableBoardPins, isFreePin, isOptionalPin, isRequiredPin, moduleSupportsDualPower, pickBestSharedPin,
  rebalanceOverflowPowerPins
} from '../../core/hardware';
import { t } from '../../i18n/index';
import type {
  ActiveComponentInstance, ComponentDef, ComponentPinSpec, EditableInstance, PinAttachment, PowerRailChoice, ProjectState, WireWaypoint
} from '../../types';
import { changeProject } from './change';
import { editModule, findModule } from './module-edit';
import { flash, notifyToast } from './notice';

const dropAttachment = (inst: EditableInstance, pinId: string): void => { delete inst.attachments?.[pinId]; };

/** Where the wire of a module pin goes. */
export interface PinTarget {
  readonly boardPinId: string;
  /** How the wire ends there, e.g. in a hole of the breadboard; without it the workbench chooses. */
  readonly attachment?: PinAttachment | null;
  /** What the message calls it; without it the label of the pin. */
  readonly label?: string;
  /** A part of the board that is switched off for it. */
  readonly freesOnboardId?: string;
}

const attachmentKey = (a: PinAttachment | null | undefined): string =>
  a ? [a.kind, 'railId' in a ? a.railId : '', 'holeIndex' in a ? a.holeIndex : ''].join('/') : '';

/** Moves the wire of a module pin. The pin loses its net of the circuit and the path of the wire; put back where it was, it keeps both. */
export function connectModulePin(instanceId: string, compPinId: string, target: PinTarget): boolean {
  const boardPin = getActiveBoard().pins[target.boardPinId];
  const found = findModule(instanceId);
  if (!found || !boardPin) return false;
  const { changed } = editModule(instanceId, (inst, p) => {
    if (target.freesOnboardId) p.onboard[target.freesOnboardId] = false;
    if (inst.pinMap[compPinId] === target.boardPinId && attachmentKey(inst.attachments?.[compPinId]) === attachmentKey(target.attachment)) return;
    clearSupplyNet(inst, compPinId);
    inst.pinMap[compPinId] = target.boardPinId;
    dropAttachment(inst, compPinId);
    if (target.attachment) inst.attachments = { ...inst.attachments, [compPinId]: target.attachment };
    delete inst.wireWaypoints?.[compPinId];
    autoConnectPendingPins(p);
  });
  if (changed) {
    notifyToast(t('toast.rewired', { comp: getDisplayLabel(found.def), pin: compPinId, dest: target.label || boardPin.label || target.boardPinId }));
  }
  return changed;
}

/** Moves a module pin and shows where it is now (the fixes of the warnings). */
export function reassignComponentPin(instanceId: string, compPinId: string, boardPinId: string): boolean {
  if (!findModule(instanceId) || !getActiveBoard().pins[boardPinId]) return false;
  connectModulePin(instanceId, compPinId, { boardPinId });
  flash(instanceId, boardPinId);
  return true;
}

const I2C_ROLES: ReadonlyArray<string> = ['I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA'];

/** Moves the bus and the supply of an I2C module to another header of the board. */
export function moveToI2CHeader(instanceId: string, headerKey: string): boolean {
  const found = findModule(instanceId);
  if (!found || found.inst.i2cHeader === headerKey) return false;
  const { changed } = editModule(instanceId, (inst, p) => {
    for (const pin of found.def.pins) {
      if (pin.role && I2C_ROLES.includes(pin.role)) delete inst.wireWaypoints?.[pin.id];
    }
    applyI2CHeaderMapping(p, inst, found.def, headerKey);
    autoConnectPendingPins(p);
  });
  if (changed) notifyToast(t('toast.rewiredI2c', { comp: getDisplayLabel(found.def), header: headerKey }));
  return changed;
}

/** The user gives a wire its own path, or takes it away (`[]`: routed automatically again). */
export function setWirePath(instanceId: string, compPinId: string, path: ReadonlyArray<WireWaypoint>): boolean {
  return editModule(instanceId, (inst) => {
    if (path.length) inst.wireWaypoints = { ...inst.wireWaypoints, [compPinId]: path.map(({ x, y }) => ({ x, y })) };
    else delete inst.wireWaypoints?.[compPinId];
  }).changed;
}

const findOptionalPin = (def: ComponentDef, compPinId: string): ComponentPinSpec | null =>
  def.pins.find((p) => p.id === compPinId && isOptionalPin(p)) ?? null;

export function activateOptionalPin(instanceId: string, compPinId: string, wantedBoardPinId: string | null = null): boolean {
  const { pins } = getActiveBoard();
  const found = findModule(instanceId);
  const spec = found && findOptionalPin(found.def, compPinId);
  if (!spec) return false;
  const comp = getDisplayLabel(found.def);
  const chosen = wantedBoardPinId && pins[wantedBoardPinId]
    ? wantedBoardPinId
    : getSuitableBoardPins(spec, instanceId, spec.id, found.def).find(isFreePin)?.id;
  if (!chosen) {
    notifyToast(t('toast.optPinNoFree', { comp, pin: compPinId }));
    return false;
  }
  const { changed } = editModule(instanceId, (inst) => {
    clearSupplyNet(inst, compPinId);
    inst.pinMap[compPinId] = chosen;
    dropAttachment(inst, compPinId);
  });
  if (changed) notifyToast(t('toast.optPinActivated', { comp, pin: compPinId, dest: pins[chosen].label || chosen }));
  flash(instanceId, chosen);
  return true;
}

export function deactivateOptionalPin(instanceId: string, compPinId: string): boolean {
  const found = findModule(instanceId);
  if (!found?.inst.pinMap[compPinId] || !findOptionalPin(found.def, compPinId)) return false;
  editModule(instanceId, (inst, p) => {
    delete inst.pinMap[compPinId];
    dropAttachment(inst, compPinId);
    autoConnectPendingPins(p);
  });
  notifyToast(t('toast.optPinDeactivated', { comp: getDisplayLabel(found.def), pin: compPinId }));
  return true;
}

function pickRailPin(inst: ActiveComponentInstance, pwrPin: ComponentPinSpec, rail: PowerRailChoice): string | null {
  const { pins, i2cHeaders } = getActiveBoard();
  if (rail === '3V3') return pickBestSharedPin('POWER_3V3', null, null, inst.instanceId, pwrPin.id);
  // Back to 5 V, an I2C module prefers the VCC pin of the header it sits on
  const headerVcc = pwrPin.role === 'I2C_VCC' && inst.i2cHeader ? i2cHeaders[inst.i2cHeader]?.VCC : undefined;
  if (headerVcc && pins[headerVcc]?.caps?.includes('5V')) return headerVcc;
  return pickBestSharedPin('POWER_5V', null, null, inst.instanceId, pwrPin.id);
}

export function setInstancePowerRail(instanceId: string, rail: PowerRailChoice): boolean {
  const found = findModule(instanceId);
  const pwrPin = found && moduleSupportsDualPower(found.def) ? getPrimaryPowerPin(found.def) : null;
  const target = found && pwrPin ? pickRailPin(found.inst, pwrPin, rail) : null;
  if (!found || !pwrPin || !target) return false;
  const { changed } = editModule(instanceId, (inst) => {
    inst.pinMap[pwrPin.id] = target;
    dropAttachment(inst, pwrPin.id);
  });
  if (changed) notifyToast(t('toast.powerRailSwitched', { comp: getDisplayLabel(found.def), rail: rail === '3V3' ? '3.3V' : '5V' }));
  flash(instanceId, target);
  return true;
}

export function setInstanceI2CAddress(instanceId: string, addr: string): boolean {
  const found = findModule(instanceId);
  const opt = found?.def.i2cAddrOptions?.find((o) => o.addr.toLowerCase() === addr.toLowerCase());
  if (!found || !opt) return false;
  const { changed } = editModule(instanceId, (inst) => {
    inst.i2cAddrOverride = opt.addr === found.def.i2cAddr ? null : opt.addr;
    applyI2cConfigPinForAddress(inst, opt.addr);
  });
  if (changed) notifyToast(t('toast.i2cAddrChanged', { comp: getDisplayLabel(found.def), addr: opt.addr }));
  return true;
}

const RAIL_ROLES: ReadonlyArray<string> = ['GND', 'POWER_5V', 'POWER_3V3', 'RESET'];

/** `rail`: all modules get their supply over the breadboard. `smart`: over the pins of the board, as long as there are free ones. */
export function setPowerRailMode(mode: ProjectState['powerRailMode']): void {
  changeProject((p) => {
    p.powerRailMode = mode;
    if (!getActiveBoard().breadboard) return;
    for (const inst of p.active) {
      const def = getCompDef(inst.compId);
      if (!def || def.onboardWirelessSlot) continue;
      for (const pin of def.pins) {
        if (!isRequiredPin(pin) || !pin.role || !RAIL_ROLES.includes(pin.role) || inst.supplyNets?.[pin.id]) continue;
        const railPin = mode === 'rail' ? getPrimarySharedPinForRole(pin.role, pin.defaultPin || null) : null;
        if (mode === 'smart') dropAttachment(inst, pin.id);
        else if (railPin) {
          inst.pinMap[pin.id] = railPin;
          inst.attachments = { ...inst.attachments, [pin.id]: { kind: 'board-breadboard', forceRail: true } };
        }
      }
    }
    if (mode === 'smart') rebalanceOverflowPowerPins(p);
  });
}
