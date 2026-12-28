// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wires modules without asking: supply pins that make room, I2C headers, open pins. All of it changes the modules of a design,
// inside of an edit of `changeProject()` or on the copy of the planner.
import { boardOf } from '../../boards';
import type { ComponentDef, ComponentPinSpec, EditableDesign, EditableInstance } from '../../types';
import { getCompDef, getDisplayLabel, isPinOpen, isRequiredPin, moduleSupports3v3 } from './catalog-queries';
import { getSharedPinCandidates, isSupplyRole, pickBestSharedPin, pickModulePin } from './pin-choice';
import { getPinUsageCounts } from './pin-usage';

/** Moves 5 V and GND of other modules off a header that an I2C module takes. */
export function relocateBorrowedHeaderPins(design: EditableDesign, headerKey: string, claimingInstId: string): void {
  const header = boardOf(design).i2cHeaders[headerKey];
  if (!header?.supportsBreadboardHub) return;
  for (const inst of design.active) {
    if (inst.instanceId === claimingInstId || inst.i2cHeader === headerKey) continue;
    for (const spec of getCompDef(inst.compId)?.pins ?? []) {
      const borrowed = spec.role === 'GND' ? header.GND : spec.role === 'POWER_5V' ? header.VCC : null;
      if (!spec.role || !borrowed || inst.pinMap[spec.id] !== borrowed) continue;
      inst.pinMap[spec.id] = pickBestSharedPin(design, spec.role, {
        fallback: spec.defaultPin || (spec.role === 'GND' ? 'PWR_GND1' : 'PWR_5V'),
        pin: { instanceId: inst.instanceId, compPinId: spec.id },
        reservedHeader: headerKey
      });
    }
  }
}

const SPREAD_ROLES: ReadonlyArray<string | undefined> = ['GND', 'POWER_5V', 'POWER_3V3'];
const MAX_MOVES = 24;

/** Moves one wire from a supply pin with several to a free one. */
function moveOneToFreePin(design: EditableDesign): boolean {
  const counts = getPinUsageCounts(design);
  for (const inst of design.active) {
    for (const spec of getCompDef(inst.compId)?.pins ?? []) {
      const pinId = inst.pinMap[spec.id];
      if (!spec.role || !SPREAD_ROLES.includes(spec.role) || !isRequiredPin(spec) || !pinId || counts[pinId] < 2) continue;
      if (inst.attachments?.[spec.id]?.kind === 'board-breadboard') continue;
      const free = getSharedPinCandidates(design, spec.role, { pin: { instanceId: inst.instanceId, compPinId: spec.id } }).find((id) => !counts[id]);
      if (!free) continue;
      inst.pinMap[spec.id] = free;
      return true;
    }
  }
  return false;
}

/** Spreads supply wires over the free pins of the board, unless all of them go over the rails of the breadboard. */
export function rebalanceOverflowPowerPins(design: EditableDesign): void {
  if (design.powerRailMode === 'rail') return;
  for (let moves = 0; moves < MAX_MOVES && moveOneToFreePin(design); moves++);
}

/** Puts an I2C module on a header, with all four wires. On a 3.3 V board it gets its supply from the pins beside it. */
export function applyI2CHeaderMapping(design: EditableDesign, inst: EditableInstance, def: ComponentDef, headerKey: string): void {
  const board = boardOf(design);
  relocateBorrowedHeaderPins(design, headerKey, inst.instanceId);
  inst.i2cHeader = headerKey;
  const header = board.i2cHeaders[headerKey];
  if (!header) return;

  const is3v3Board = board.electrical.logicVoltage < 5;
  const supply = (role: string, spec: ComponentPinSpec, fallback: string): string | null =>
    (is3v3Board ? pickBestSharedPin(design, role, { fallback, pin: { instanceId: inst.instanceId, compPinId: spec.id } }) : fallback);
  for (const spec of def.pins) {
    if (spec.role === 'I2C_VCC') inst.pinMap[spec.id] = supply(moduleSupports3v3(def) ? 'POWER_3V3' : 'POWER_5V', spec, header.VCC);
    if (spec.role === 'I2C_GND') inst.pinMap[spec.id] = supply('GND', spec, header.GND);
    if (spec.role === 'I2C_SCL') inst.pinMap[spec.id] = header.SCL;
    if (spec.role === 'I2C_SDA') inst.pinMap[spec.id] = header.SDA;
  }
}

/** Gives a module pin the board pin it gets when nobody chooses, see `pickModulePin()`. `null`: there is none, nothing changed. */
export function connectWithoutAsking(design: EditableDesign, inst: EditableInstance, def: ComponentDef, spec: ComponentPinSpec): string | null {
  const pinId = pickModulePin(design, { spec, def, instanceId: inst.instanceId });
  if (!pinId) return null;
  inst.pinMap[spec.id] = pinId;
  if (design.powerRailMode === 'rail' && boardOf(design).breadboard && isSupplyRole(spec.role)) {
    inst.attachments = { ...inst.attachments, [spec.id]: { kind: 'board-breadboard', forceRail: true } };
  }
  return pinId;
}

/** Connects all module pins that need a wire and have none. Returns what it connected, for the message. */
export function autoConnectPendingPins(design: EditableDesign): string[] {
  return design.active.flatMap((inst) => {
    const def = getCompDef(inst.compId);
    if (!def) return [];
    return def.pins.filter((spec) => isPinOpen(inst, spec)).flatMap((spec) => {
      const pinId = connectWithoutAsking(design, inst, def, spec);
      return pinId ? [`${getDisplayLabel(def)} (${spec.id}) → ${pinId}`] : [];
    });
  });
}
