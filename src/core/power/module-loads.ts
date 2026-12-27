// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Servos and motors with a supply of their own: which module pin hangs on which net of the circuit, and what it draws (100% DOM-Free)
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec, MotorGroup, PinSupplySpec, SupplyLoad } from '../../types';

const GND = 'NET_GND';

export type ModuleInstance = Pick<ActiveComponentInstance, 'instanceId' | 'compId' | 'pinMap' | 'supplyNets'>;
export type ModuleLookup = (compId: string) => ComponentDef | null | undefined;

/** A pin that may get a source of its own, with the values of its data sheet. */
export type SupplyPinSpec = ComponentPinSpec & { readonly supply: PinSupplySpec };

export function listSupplyPins(def: ComponentDef | null | undefined): SupplyPinSpec[] {
  return (def?.pins ?? []).filter((p): p is SupplyPinSpec => p.supply !== undefined);
}

/** True for the plus pins above and for the ground pins that belong to them: only these may hang on a net of the circuit. */
export function canUseSupplyNet(def: ComponentDef | null | undefined, pinId: string): boolean {
  return listSupplyPins(def).some((p) => p.id === pinId || p.supply.groundPin === pinId);
}

/** The motors are shared out in the order they were added: each driver takes as many as it has outputs. */
function motorsBehind(active: ReadonlyArray<ModuleInstance>, getDef: ModuleLookup, driver: ModuleInstance, outputs: number): MotorGroup | null {
  const motorIds = active.map((i) => i.compId).filter((id) => getDef(id)?.motor && getDef(id)?.requiresDriver === driver.compId);
  const spec = motorIds.length > 0 ? getDef(motorIds[0]) : null;
  if (!spec?.motor) return null;
  const drivers = active.filter((i) => i.compId === driver.compId);
  const before = drivers.findIndex((i) => i.instanceId === driver.instanceId) * outputs;
  const count = Math.min(outputs, Math.max(0, motorIds.length - before));
  return count > 0 ? { ...spec.motor, compId: spec.id, count } : null;
}

/** All nets the ground of a load is on: its own ground pin and every pin the module joins with it. */
function groundNetsOf(inst: ModuleInstance, def: ComponentDef, groundPin: string): string[] {
  const joined = def.pins.filter((p) => p.id === groundPin || p.joinedWith === groundPin || def.pins.some((g) => g.id === groundPin && g.joinedWith === p.id));
  const nets = joined.flatMap((p) => inst.supplyNets?.[p.id] ?? (inst.pinMap[p.id] ? GND : []));
  return [...new Set(nets)];
}

/** Every module pin that hangs on a net of the circuit and draws current there. */
export function listModuleLoads(active: ReadonlyArray<ModuleInstance>, getDef: ModuleLookup): SupplyLoad[] {
  return active.flatMap((inst) => {
    const def = getDef(inst.compId);
    if (!def || !inst.supplyNets) return [];
    return listSupplyPins(def).flatMap((pin): SupplyLoad[] => {
      const netId = inst.supplyNets?.[pin.id];
      if (!netId) return [];
      const needs = pin.supply;
      const motors = needs.motorOutputs ? motorsBehind(active, getDef, inst, needs.motorOutputs) : null;
      return [{
        instanceId: inst.instanceId,
        compId: inst.compId,
        pinId: pin.id,
        netId,
        groundNets: groundNetsOf(inst, def, needs.groundPin),
        needs,
        currentMa: motors ? motors.count * motors.idleMa : (needs.currentMa ?? 0),
        stallMa: motors ? motors.count * motors.stallMa : (needs.stallMa ?? 0),
        motors
      }];
    });
  });
}

/** What a module still draws from the board when some of its pins have a supply of their own. */
export function boardCurrentOf(def: ComponentDef, inst: Pick<ModuleInstance, 'supplyNets'>): number {
  const own = listSupplyPins(def).reduce((sum, p) => sum + (inst.supplyNets?.[p.id] ? (p.supply.currentMa ?? 0) : 0), 0);
  return Math.max(0, (def.currentMa || 0) - own);
}
