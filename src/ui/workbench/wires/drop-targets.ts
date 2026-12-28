// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the wire of a module pin may go, and connecting it there. The drag itself is in ./wire-drag.
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec, I2CHeaderPinRole, PinAttachment } from '../../../types';
import { state } from '../../../core/state';
import { getCompDef, getPinUsageCounts, getSuitableBoardPins, moduleSupportsDualPower } from '../../../core/hardware';
import { canUseSupplyNet } from '../../../core/power';
import { getBreadboardDropTarget } from '../../../core/breadboard';
import { getCarrierRowAnchorBoardPt, getCarrierRowHoleTargets, getCarrierPowerRailTargets } from '../../../core/carrier-breadboard';
import { boardToMaster } from '../../../core/routing';
import { getActiveBoard, isBoardCarrierActive } from '../../../boards';
import { t } from '../../../i18n/index';
import { connectModulePin, moveToI2CHeader } from '../../../store/project';
import { getCanvasDrawing, wireKeyOf } from '../canvas-drawing';
import { getModuleLinkHost } from './module-links';
import type { LockedDropTarget, WireDropTarget } from './types';

const I2C_PIN_ROLES: readonly string[] = ['I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA'];
const I2C_HEADER_KEYS: ReadonlyArray<I2CHeaderPinRole> = ['VCC', 'GND', 'SCL', 'SDA'];
const SHARED_ATTACHMENT_ROLES = ['GND', 'POWER_5V', 'POWER_3V3', 'RESET'];

export interface DropTargets {
  valid: WireDropTarget[];
  /** Pins that would suit, but belong to a part of the board. */
  locked: LockedDropTarget[];
}

const isI2cPin = (pin: ComponentPinSpec): boolean => I2C_PIN_ROLES.includes(pin.role ?? '');
const headerRoleOf = (role: string): I2CHeaderPinRole => role.replace('I2C_', '') as I2CHeaderPinRole;

type HolesByStrip = Map<string, Set<number>>;

function addHole(holes: HolesByStrip, strip: string, holeIdx: number): void {
  const taken = holes.get(strip) ?? new Set<number>();
  holes.set(strip, taken.add(holeIdx));
}

/** The holes of the carrier breadboard that other wires already sit in. */
function collectOccupiedCarrierHoles(instId: string, compPinId: string): { rows: HolesByStrip; rails: HolesByStrip } {
  const rows: HolesByStrip = new Map();
  const rails: HolesByStrip = new Map();
  const { carrierHoles, feeders } = getCanvasDrawing();
  const own = wireKeyOf(instId, compPinId);
  for (const [wireKey, hole] of Object.entries(carrierHoles)) {
    if (wireKey === own) continue;
    if (hole.kind === 'row') addHole(rows, hole.bpId, hole.holeIdx);
    else addHole(rails, hole.railId, hole.holeIdx);
  }
  for (const f of feeders) addHole(rows, f.feederPinId, f.feederRowHoleIdx);
  return { rows, rails };
}

/** A supply pin of a servo or a motor driver may also end at a part of the circuit, e.g. at a battery. */
function listPartTargets(def: ComponentDef, pinId: string): WireDropTarget[] {
  if (!canUseSupplyNet(def, pinId)) return [];
  return (getModuleLinkHost()?.listTargets() ?? []).map((part) => ({
    boardPinId: '', part, label: part.label, shortLabel: part.shortLabel, masterPt: part.pt
  }));
}

/** Boards with several I²C headers: the module moves there with all its wires, so every pin of a header leads to it. */
function listHeaderTargets(def: ComponentDef, pin: ComponentPinSpec): WireDropTarget[] {
  const board = getActiveBoard();
  const targets: WireDropTarget[] = [];
  for (const [hk, header] of Object.entries(board.i2cHeaders)) {
    const mainPin = header[headerRoleOf(pin.role ?? '')];
    for (const key of I2C_HEADER_KEYS) {
      const bpId = header[key];
      const raw = board.pins[bpId];
      if (!raw) continue;
      targets.push({
        boardPinId: bpId,
        i2cHeader: hk,
        label: t('drag.i2cHeader', { hk }),
        shortLabel: bpId === mainPin ? hk : '',
        masterPt: boardToMaster(raw.x, raw.y)
      });
    }
  }
  // The supply of a module for both voltages may also go to 3.3 V; data and GND stay on the header
  if (pin.role === 'I2C_VCC' && moduleSupportsDualPower(def)) {
    for (const [bpId, raw] of Object.entries(board.pins)) {
      if (raw.blocked || !(raw.caps || []).includes('3V3')) continue;
      targets.push({
        boardPinId: bpId,
        label: raw.label || bpId,
        shortLabel: bpId.replace('PWR_', ''),
        masterPt: boardToMaster(raw.x, raw.y)
      });
    }
  }
  return targets;
}

/** The free pins of the board that suit, and those that a part of the board holds. */
function listPinTargets(inst: ActiveComponentInstance, def: ComponentDef, pin: ComponentPinSpec): DropTargets {
  const board = getActiveBoard();
  const occupied = isBoardCarrierActive(board, state.carrierEnabled) ? collectOccupiedCarrierHoles(inst.instanceId, pin.id) : null;
  const valid: WireDropTarget[] = [];
  const locked: LockedDropTarget[] = [];
  for (const c of getSuitableBoardPins(state, { spec: pin, def, instanceId: inst.instanceId })) {
    const raw = board.pins[c.id];
    if (c.takenBy || !raw) continue;
    if (c.onboardBy) {
      const anchor = getCarrierRowAnchorBoardPt(c.id) || raw;
      locked.push({
        boardPinId: c.id,
        onboardId: c.onboardBy.onboardId,
        onboardName: c.onboardBy.name,
        canToggle: !c.onboardBy.hardwired && !c.onboardBy.lockedBySlot,
        label: t('drag.lockedByOnboard', { pin: c.id, name: c.onboardBy.name }),
        shortLabel: c.id,
        masterPt: boardToMaster(anchor.x, anchor.y)
      });
    } else if (occupied) {
      // Every free hole of the row on its own (e.g. 1a, 1b, 1c, 1d)
      valid.push(...getCarrierRowHoleTargets(c.id, raw, occupied.rows));
    } else {
      valid.push({
        boardPinId: c.id,
        label: c.label,
        shortLabel: c.id.replace('PWR_', ''),
        masterPt: boardToMaster(raw.x, raw.y)
      });
    }
  }
  // The supply rail of a breadboard on the board, and each hole of the outer rails of a carrier breadboard
  const rail = getBreadboardDropTarget(pin, getCanvasDrawing().rails);
  if (rail) valid.push(rail);
  if (occupied) valid.push(...getCarrierPowerRailTargets(pin, def, occupied.rails));
  return { valid, locked };
}

/** Where the pin may go; `null` for a pin that cannot be moved. */
export function findDropTargets(inst: ActiveComponentInstance, def: ComponentDef, pin: ComponentPinSpec): DropTargets | null {
  const parts = listPartTargets(def, pin.id);
  const hasMultiI2cHeaders = Object.keys(getActiveBoard().i2cHeaders || {}).length > 1;
  if (isI2cPin(pin) && def.i2cHeaderSelectable && hasMultiI2cHeaders) {
    return { valid: [...parts, ...listHeaderTargets(def, pin)], locked: [] };
  }
  if (pin.selectable || isI2cPin(pin)) {
    const { valid, locked } = listPinTargets(inst, def, pin);
    return { valid: [...parts, ...valid], locked };
  }
  return parts.length ? { valid: parts, locked: [] } : null;
}

/** Connects the pin with the board where the wire was dropped; returns whether the project changed. */
export function connectToTarget(instanceId: string, pinId: string, target: WireDropTarget): boolean {
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const role = getCompDef(inst?.compId ?? '')?.pins.find((p) => p.id === pinId)?.role ?? '';
  if (!inst) return false;
  if (target.i2cHeader) {
    if (target.i2cHeader !== inst.i2cHeader) return moveToI2CHeader(instanceId, target.i2cHeader);
    // Its own header: the supply pin may come back from 3.3 V, the others are there already
    return connectModulePin(instanceId, pinId, { boardPinId: getActiveBoard().i2cHeaders[target.i2cHeader][headerRoleOf(role)] });
  }
  return connectModulePin(instanceId, pinId, {
    boardPinId: target.boardPinId,
    attachment: attachmentAt(target, instanceId, pinId, role),
    label: target.label
  });
}

/** How the wire ends at the target: in the hole it was dropped on, or for shared nets where the board has room for one more. */
function attachmentAt(target: WireDropTarget, instanceId: string, pinId: string, role: string): PinAttachment | null {
  if (target.forceBreadboard) return { kind: 'board-breadboard', forceRail: true };
  if (target.carrierRailId) {
    return {
      kind: 'carrier-rail',
      railId: target.carrierRailId,
      ...(typeof target.carrierRailHoleIdx === 'number' ? { holeIndex: target.carrierRailHoleIdx } : {})
    };
  }
  if (typeof target.carrierRowHoleIdx === 'number') return { kind: 'carrier-row', holeIndex: target.carrierRowHoleIdx };
  if (!SHARED_ATTACHMENT_ROLES.includes(role)) return null;
  const board = getActiveBoard();
  if (isBoardCarrierActive(board, state.carrierEnabled)) return { kind: 'carrier-row' };
  const isTaken = Boolean(getPinUsageCounts(state, { instanceId, compPinId: pinId })[target.boardPinId]);
  return board.breadboard && isTaken ? { kind: 'board-breadboard', forceRail: true } : null;
}
