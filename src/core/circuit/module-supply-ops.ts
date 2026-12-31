// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wiring steps for the second supply: a battery for servos and motors, the common ground and its connector on the Shield (100% DOM-Free)
import type { BoardProfile, CircuitDocument, SupplyLoad } from '../../types';
import { pruneUnusedNets } from './circuit-nets';
import {
  ADAPTER_PART_ID, BATTERY_PART_ID, canSwitchOff, endOfMinusWire, findSourceConnector, isSourcePart, MOTOR_PACK, SHIELD_CONNECTORS, traceSupplyLead, type ShieldConnector
} from '../power';
import { addDiscretePart, assignPartPinNet, connectPartPins, resolveBoardPinNetDef, upsertNet } from './circuit-ops';
import { headerNets, nearestHeaderPin } from './header-pins';
import { insertLeadParts, spotBelow, TURNED_LABEL_ROOM, turnOf } from './supply-ops';

const GND = 'NET_GND';
/** Usual name of a motor supply in circuit diagrams; the schematic and the Shield show it. */
const MOTOR_NET_LABEL = 'VMOT';

export interface ModuleSource {
  readonly doc: CircuitDocument;
  readonly partId: string;
  readonly plusNet: string;
  readonly minusNet: string;
}

export interface ModuleSourceOptions {
  /** A source of the circuit; without it a new pack of 4 AA is added. */
  readonly partId?: string;
  /** Where the module joins its plus wire. A plus wire that is still open gets a net of its own. */
  readonly plusNet?: string;
  /** The board pin its minus goes to: this wire is the common ground. */
  readonly gndPinId: string;
  readonly workbenchPos?: { readonly x: number; readonly y: number };
}

/** A source with plus on a net of its own and minus on the ground of the board. What is wired already stays as it is. */
export function wireModuleSource(doc: CircuitDocument, board: BoardProfile, { partId, plusNet, gndPinId, workbenchPos }: ModuleSourceOptions): ModuleSource | null {
  const known = partId ? doc.parts.find((p) => p.id === partId && isSourcePart(p)) : undefined;
  if (partId && !known) return null;
  const added = known ? { doc, part: known } : addDiscretePart(doc, BATTERY_PART_ID, { params: { cellType: 'AA', cells: MOTOR_PACK }, ...(workbenchPos ? { workbenchPos } : {}) });
  const { id, pinNets } = added.part;
  const plus = pinNets['+'] ? added.doc : assignPartPinNet(added.doc, board, id, '+', { kind: 'new-node', label: MOTOR_NET_LABEL });
  const wired = pinNets['-'] ? plus : assignPartPinNet(plus, board, id, '-', { kind: 'board-pin', boardPinId: gndPinId });
  const source = wired.parts.find((p) => p.id === id);
  const joined = plusNet ?? source?.pinNets['+'];
  const minusNet = source && endOfMinusWire(wired, source);
  return joined && minusNet ? { doc: wired, partId: id, plusNet: joined, minusNet } : null;
}

/** The net a module pin joins when it is wired to a part pin. A pin without a net gets a new one. */
export function netForModulePin(
  doc: CircuitDocument, board: BoardProfile, partId: string, pinId: string, isPlus: boolean
): { readonly doc: CircuitDocument; readonly netId: string } | null {
  const netOf = (d: CircuitDocument): string | undefined => d.parts.find((p) => p.id === partId)?.pinNets[pinId];
  const known = netOf(doc);
  if (known) return { doc, netId: known };
  const next = assignPartPinNet(doc, board, partId, pinId, { kind: 'new-node', ...(isPlus ? { label: MOTOR_NET_LABEL } : {}) });
  const netId = netOf(next);
  return netId ? { doc: next, netId } : null;
}

/** Joins the minus wire of a source with the ground of the board (SUP-07). Everything on that wire comes along. */
export function connectCommonGround(doc: CircuitDocument, board: BoardProfile, partId: string, gndPinId: string): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  if (!source) return doc;
  const minus = endOfMinusWire(doc, source);
  if (minus === GND) return doc;
  if (!minus) return assignPartPinNet(doc, board, partId, '-', { kind: 'board-pin', boardPinId: gndPinId });
  const parts = doc.parts.map((p) => {
    if (!Object.values(p.pinNets).includes(minus)) return p;
    return { ...p, pinNets: Object.fromEntries(Object.entries(p.pinNets).map(([pin, net]) => [pin, net === minus ? GND : net])) };
  });
  return { ...doc, parts, nets: pruneUnusedNets(parts, upsertNet(doc.nets, resolveBoardPinNetDef(board, gndPinId))) };
}

/** The connectors for a source that feeds motors only, as modules or at another connector, and has none yet. */
export function listModuleConnectors(doc: CircuitDocument, board: BoardProfile, partId: string, loads: ReadonlyArray<SupplyLoad>): ShieldConnector[] {
  const source = doc.parts.find((p) => p.id === partId);
  if (!source || !headerNets(board).has(GND) || findSourceConnector(doc, source)) return [];
  const { input, loads: fed, connectors, state } = traceSupplyLead(board, doc, source, loads);
  if (input || fed.length + connectors.length === 0 || state !== 'connected' || source.pinNets['-'] !== GND) return [];
  return source.partDefId === ADAPTER_PART_ID ? ['dc-jack'] : SHIELD_CONNECTORS.map((c) => c.partDefId);
}

/**
 * Puts a connector for the motor supply on the Shield, and for a battery the switch behind it when there is none. No
 * diode, because this source never meets USB, and no fuse: motors start with a multiple of their running current.
 */
export function connectModulesToShield(
  doc: CircuitDocument,
  board: BoardProfile,
  partId: string,
  connector: ShieldConnector,
  loads: ReadonlyArray<SupplyLoad>
): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  if (!source || !listModuleConnectors(doc, board, partId, loads).includes(connector)) return doc;
  const spec = SHIELD_CONNECTORS.find((c) => c.partDefId === connector)!;
  const { loads: fed, connectors } = traceSupplyLead(board, doc, source, loads);
  const hasSwitch = [...fed, ...connectors].every((l) => canSwitchOff(l.stages));
  const rotation = turnOf(source, connector);
  const pos = spotBelow(doc, source, rotation ? TURNED_LABEL_ROOM : 0);
  const added = addDiscretePart(doc, connector, { ...(pos ? { workbenchPos: pos } : {}), rotation });
  const guarded = hasSwitch || source.partDefId === ADAPTER_PART_ID ? added.doc : insertLeadParts(added.doc, board, partId, ['switch'], 0, loads);
  const joined = connectPartPins(guarded, partId, '+', added.part.id, spec.plus).doc;
  const gndPin = joined.nets.find((n) => n.id === GND)?.boardPinIds[0];
  const minusPin = gndPin ? nearestHeaderPin(board, GND, gndPin) : undefined;
  return assignPartPinNet(joined, board, added.part.id, spec.minus, minusPin ? { kind: 'board-pin', boardPinId: minusPin } : { kind: 'net', netId: GND });
}
