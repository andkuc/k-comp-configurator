// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Who is on the pins of the board: modules, Shield, battery measurement, parts of the board and parts of the circuit
import { boardOf } from '../../boards';
import { tOnboard } from '../../i18n/index';
import type { ActiveComponentInstance, BoardProfile, Design, OnboardPinUsageEntry, PinClaim, PinOccupancy } from '../../types';
import { findMonitorDivider, isSourcePart } from '../power';
import { summarizeShieldDocument } from '../shield-summary';
import { getCompDef } from './catalog-queries';
import { circuitClaimId, listPartsOnPins, nameAtPin } from './circuit-pins';

/** A pin of a module on the canvas. Whoever looks for a new place for it does not count the wire it has now. */
export interface ModulePinRef {
  readonly instanceId: string;
  readonly compPinId: string;
}

/** The wires from a module to pins of the board, without the one of `except`. */
function listWires({ instanceId, pinMap }: ActiveComponentInstance, except?: ModulePinRef): Array<{ readonly compPinId: string; readonly pinId: string }> {
  return Object.entries(pinMap).flatMap(([compPinId, pinId]) =>
    pinId && !(instanceId === except?.instanceId && compPinId === except.compPinId) ? [{ compPinId, pinId }] : []);
}

type Claims = Record<string, PinClaim>;

/** The pins with a wire of a module. A module in the wireless slot has the pins of the slot without one. */
function claimModulePins(claims: Claims, design: Design, board: BoardProfile, except?: ModulePinRef): void {
  const slotPins = board.onboardPeripherals.find((o) => o.isWirelessSlot)?.pins ?? [];
  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const claim = (pinId: string, compPinId: string): void => {
      claims[pinId] = { instanceId: inst.instanceId, compName: def.name, compPinId };
    };
    for (const { pinId, roleSuffix } of def.onboardWirelessSlot ? slotPins : []) {
      claim(pinId, roleSuffix === 'RX' ? 'TX' : roleSuffix === 'TX' ? 'RX' : (roleSuffix || pinId));
    }
    for (const { pinId, compPinId } of listWires(inst, except)) {
      if (board.pins[pinId] && !board.pins[pinId].shared) claim(pinId, compPinId);
    }
  }
}

/** The pin that measures a battery. */
function claimMeasuringPins(claims: Claims, { circuit }: Design, board: BoardProfile): void {
  if (circuit?.boardId !== board.id) return;
  for (const source of circuit.parts.filter(isSourcePart)) {
    const pinId = findMonitorDivider(board, circuit, source)?.pinId;
    if (pinId) claims[pinId] ??= { instanceId: circuitClaimId(source.id), compName: source.refDes, compPinId: pinId };
  }
}

function claimShieldPins(claims: Claims, { shield }: Design, board: BoardProfile): void {
  for (const sig of summarizeShieldDocument(shield, board)?.logicalSignals ?? []) {
    if (!sig.boardPinId || sig.kind === 'i2c-bus-tap' || sig.kind === 'power-input') continue;
    const pin = board.pins[sig.boardPinId];
    if (pin && !pin.shared) {
      claims[sig.boardPinId] ??= { instanceId: `shield:${sig.id}`, compName: `Shield (${sig.label})`, compPinId: sig.boardPinId };
    }
  }
}

/** Who has a pin for itself. Supply pins and buses serve any number and are nobody's. */
export function getExternalPinClaims(design: Design, except?: ModulePinRef): Record<string, PinClaim> {
  const board = boardOf(design);
  const claims: Claims = {};
  claimModulePins(claims, design, board, except);
  claimMeasuringPins(claims, design, board);
  claimShieldPins(claims, design, board);
  return claims;
}

/** The pins of the parts of the board that are switched on, and of the wireless slot with a module in it. */
export function getOnboardPinUsage(design: Design): Record<string, OnboardPinUsageEntry> {
  const board = boardOf(design);
  const used: Record<string, OnboardPinUsageEntry> = {};
  const hasWirelessComp = design.active.some((i) => getCompDef(i.compId)?.onboardWirelessSlot);

  for (const ob of board.onboardPeripherals) {
    const isSlotLocked = Boolean(ob.isWirelessSlot && hasWirelessComp);
    if (!design.onboard[ob.id] && !isSlotLocked) continue;
    const baseName = tOnboard(board, ob, 'name');
    for (const p of (ob.pins || [])) {
      const label = p.roleSuffix ? `${baseName} ${p.roleSuffix}` : (p.roleLabel || baseName);
      used[p.pinId] = {
        onboardId: ob.id,
        name: label,
        dip: p.dip ?? ob.dip ?? null,
        color: ob.accent || '#38bdf8',
        ...(isSlotLocked ? { lockedBySlot: true } : { hardwired: Boolean(p.hardwired ?? ob.hardwired) })
      };
    }
  }
  return used;
}

/**
 * What is on each pin of the board, for lists, tooltips and numbers. The claims alone leave out circuit parts, because they also
 * decide about DIP switches and conflicts.
 */
export function getPinOccupancy(design: Design, claims: Readonly<Record<string, PinClaim>>): Record<string, PinOccupancy> {
  const board = boardOf(design);
  const onboard = getOnboardPinUsage(design);
  const partsOnPins = listPartsOnPins(board, design.circuit);
  return Object.fromEntries(Object.entries(board.pins).map(([pinId, pin]) => {
    const claim = claims[pinId] ?? null;
    const parts = partsOnPins.get(pinId) ?? [];
    const source = design.circuit?.parts.find((p) => claim?.instanceId === circuitClaimId(p.id));
    return [pinId, {
      claim,
      onboard: onboard[pinId] ?? null,
      parts: parts.map((p) => nameAtPin(board, p)),
      partId: (source ?? parts[0])?.id ?? null,
      isFree: !pin.blocked && !claim && !onboard[pinId] && parts.length === 0
    }];
  }));
}

const NOTHING: PinOccupancy = { claim: null, onboard: null, parts: [], partId: null, isFree: true };

/** What is on a pin. On one that the board does not have, there is nothing. */
export const occupancyOf = (occupancy: Readonly<Record<string, PinOccupancy>>, pinId: string): PinOccupancy => occupancy[pinId] ?? NOTHING;

/** How many wires of modules end on each pin. */
export function getPinUsageCounts(design: Pick<Design, 'active'>, except?: ModulePinRef): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { pinId } of design.active.flatMap((inst) => listWires(inst, except))) counts[pinId] = (counts[pinId] || 0) + 1;
  return counts;
}

/** The I2C headers with modules on them, without the one of `exceptInstanceId`. */
export function getUsedI2CHeaders({ active }: Pick<Design, 'active'>, exceptInstanceId?: string): Set<string> {
  return new Set(active.flatMap((inst) => (inst.i2cHeader && inst.instanceId !== exceptInstanceId ? [inst.i2cHeader] : [])));
}
