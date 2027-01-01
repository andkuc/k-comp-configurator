// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Module pins on nets of the circuit: connect them, take them back, and let them follow the circuit, all inside of an edit of `changeProject()`
import { boardOf } from '../../boards';
import { t } from '../../i18n/index';
import type {
  ActiveComponentInstance, CircuitDocument, ComponentDef, EditableDesign, EditableInstance, SupplyLoad, WarningQuickAction
} from '../../types';
import { canUseSupplyNet, followSupplyNets, listSupplyPins, loadAt, type SupplyPinSpec } from '../power';
import { getCompDef, getDisplayLabel } from './catalog-queries';
import { autoConnectPendingPins } from './pin-allocator';

/** The first pin of a module that may have a supply of its own; so far no module has two. */
export function getSupplyPin(inst: ActiveComponentInstance): SupplyPinSpec | null {
  return listSupplyPins(getCompDef(inst.compId))[0] ?? null;
}

/** What the module would draw from a source of its own. */
export function getWouldBeLoad(active: ReadonlyArray<ActiveComponentInstance>, inst: ActiveComponentInstance): SupplyLoad | null {
  const pin = getSupplyPin(inst);
  return pin ? loadAt(active, getCompDef, inst.instanceId, pin.id, inst.supplyNets?.[pin.id] ?? 'NET_NEW') : null;
}

/** The servo that draws most from the board: a supply of its own relieves the board most. */
export function heaviestOnBoard(active: ReadonlyArray<ActiveComponentInstance>): ActiveComponentInstance | null {
  const drawOf = (inst: ActiveComponentInstance): number => {
    const pin = getSupplyPin(inst);
    return pin && inst.pinMap[pin.id] ? (pin.supply.currentMa ?? 0) : 0;
  };
  return active.reduce<ActiveComponentInstance | null>((best, inst) => (drawOf(inst) > (best ? drawOf(best) : 0) ? inst : best), null);
}

/** The way out of "too much current" for the warnings bar: a button, as long as there is a servo to move. */
export function ownSupplyAction(active: ReadonlyArray<ActiveComponentInstance>): WarningQuickAction[] {
  const inst = heaviestOnBoard(active);
  return inst ? [{ ownSupply: { instanceId: inst.instanceId }, label: t('supply.ownFor', { name: getDisplayLabel(getCompDef(inst.compId)) }) }] : [];
}

/** Moves one pin from the board to a net of the circuit. */
export function setSupplyNet(inst: EditableInstance, pinId: string, netId: string): boolean {
  if (!canUseSupplyNet(getCompDef(inst.compId), pinId)) return false;
  inst.supplyNets = { ...inst.supplyNets, [pinId]: netId };
  delete inst.pinMap[pinId];
  if (inst.attachments) delete inst.attachments[pinId];
  if (inst.wireWaypoints) delete inst.wireWaypoints[pinId];
  return true;
}

export function clearSupplyNet(inst: EditableInstance, pinId: string): void {
  if (!inst.supplyNets) return;
  const { [pinId]: _gone, ...rest } = inst.supplyNets;
  if (Object.keys(rest).length > 0) inst.supplyNets = rest;
  else delete inst.supplyNets;
  if (inst.wireWaypoints) delete inst.wireWaypoints[pinId];
}

/** The plus wire to the source, and the ground wire too when the ground pin has none yet (a servo keeps the one to the board). */
export function connectModuleToSource(inst: EditableInstance, nets: { readonly plusNet: string; readonly minusNet: string }): void {
  const pin = getSupplyPin(inst);
  if (!pin) return;
  setSupplyNet(inst, pin.id, nets.plusNet);
  const { groundPin } = pin.supply;
  if (!inst.pinMap[groundPin] && !inst.supplyNets?.[groundPin]) setSupplyNet(inst, groundPin, nets.minusNet);
}

/** Puts the ground pin of a load on GND of the circuit (SUP-07). Only this wire moves: the old net may carry anything, even the plus of the source. */
export function connectGroundPin(design: EditableDesign, { instanceId, needs }: SupplyLoad): void {
  const inst = design.active.find((i) => i.instanceId === instanceId);
  if (inst) setSupplyNet(inst, needs.groundPin, 'NET_GND');
}

/** Takes a module off its source: a servo goes back to 5 V of the board, the motor pin of a driver stays open. */
export function disconnectModuleFromSource(design: EditableDesign, inst: EditableInstance): void {
  for (const pinId of Object.keys(inst.supplyNets ?? {})) clearSupplyNet(inst, pinId);
  autoConnectPendingPins(design);
}

/** After a change of the circuit: pins follow a renamed net. Returns the modules that lost their source and are back on the board. */
export function syncModulesWithCircuit(
  design: EditableDesign,
  prev: CircuitDocument | null,
  next: CircuitDocument | null
): ComponentDef[] {
  const lost = new Map<string, ComponentDef>();
  for (const { instanceId, pinId, netId } of followSupplyNets(boardOf(design), prev, next, design.active, getCompDef)) {
    const inst = design.active.find((i) => i.instanceId === instanceId);
    const def = inst && getCompDef(inst.compId);
    if (!inst || !def) continue;
    if (netId) setSupplyNet(inst, pinId, netId);
    else {
      clearSupplyNet(inst, pinId);
      lost.set(instanceId, def);
    }
  }
  if (lost.size > 0) autoConnectPendingPins(design);
  return [...lost.values()];
}
