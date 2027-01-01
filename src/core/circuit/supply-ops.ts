// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wiring steps the app does for the user: plug a source into the jack or wire it to the Shield, put fuse, switch and diode into its lead (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, SupplyLoad, SupplyReport } from '../../types';
import { resolveBoardNet } from '../board-nets';
import {
  ADAPTER_PART_ID, computeSupplyStatuses, FUSE_PART_ID, isSourcePart, pickFuse, SHIELD_CONNECTORS, traceSupplyLead, type ShieldConnector
} from '../power';
import { addDiscretePart, assignPartPinNet, connectPartPins, disconnectCircuitPin } from './circuit-ops';
import { headerNets, nearestHeaderPin } from './header-pins';

/** Room between a battery and the parts of its lead, placed one below the other on the canvas. */
const LEAD_PART_OFFSET_Y = 76;

/**
 * Parts for a lead in the order the current passes them. The fuse comes first, so a short circuit anywhere behind it
 * is cut. The current enters a switch at COM, a diode at its anode.
 */
const LEAD_PARTS = [
  { kind: 'fuse', partDefId: FUSE_PART_ID, inPin: '1', outPin: '2' },
  { kind: 'switch', partDefId: 'switch', inPin: '2', outPin: '1' },
  { kind: 'diode', partDefId: 'diode', inPin: 'A', outPin: 'K' }
] as const;

export type LeadPartKind = (typeof LEAD_PARTS)[number]['kind'];

/** The jack of the board as long as nothing is plugged in; there is only one plug at a time. */
function findFreeJack(board: BoardProfile, doc: CircuitDocument): { readonly plusPin: string; readonly minusPin: string } | null {
  const jack = board.powerInputs?.find((i) => i.connector === 'barrel-jack');
  if (!jack) return null;
  const netId = resolveBoardNet(board, jack.plusPin).id;
  return doc.parts.some((p) => Object.values(p.pinNets).includes(netId)) ? null : jack;
}

/** True for a source that hangs in the air: neither of its two wires leads anywhere. */
function isUnwiredSource(part: CircuitPartInstance | undefined): boolean {
  return Boolean(part && isSourcePart(part) && !part.pinNets['+'] && !part.pinNets['-']);
}

export function canConnectToJack(doc: CircuitDocument, board: BoardProfile, partId: string): boolean {
  return isUnwiredSource(doc.parts.find((p) => p.id === partId)) && findFreeJack(board, doc) !== null;
}

/** Wires a source without wires to the DC jack. The circuit stays as it is when the jack is taken or does not exist. */
export function connectToJack(doc: CircuitDocument, board: BoardProfile, partId: string): CircuitDocument {
  const jack = findFreeJack(board, doc);
  if (!jack || !isUnwiredSource(doc.parts.find((p) => p.id === partId))) return doc;
  const plus = assignPartPinNet(doc, board, partId, '+', { kind: 'board-pin', boardPinId: jack.plusPin });
  return assignPartPinNet(plus, board, partId, '-', { kind: 'board-pin', boardPinId: jack.minusPin });
}

/** The first place below the source where no other part lies. `gap`: additional room above the part. */
export function spotBelow(doc: CircuitDocument, source: CircuitPartInstance, gap = 0): { readonly x: number; readonly y: number } | null {
  const from = source.workbenchPos;
  if (!from) return null;
  const inTheWay = (y: number): { readonly y: number } | null | undefined =>
    doc.parts.find((p) => p.workbenchPos && Math.abs(p.workbenchPos.x - from.x) < LEAD_PART_OFFSET_Y && Math.abs(p.workbenchPos.y - y) < LEAD_PART_OFFSET_Y)?.workbenchPos;
  let y = from.y + LEAD_PART_OFFSET_Y + gap;
  for (let other = inTheWay(y); other; other = inTheWay(y)) y = other.y + LEAD_PART_OFFSET_Y;
  return { x: from.x, y };
}

/** Cuts the plus wire where the part belongs and puts it in between. */
function insertLeadPart(
  doc: CircuitDocument,
  board: BoardProfile,
  source: CircuitPartInstance,
  kind: LeadPartKind,
  loadMa: number,
  loads: ReadonlyArray<SupplyLoad>
): CircuitDocument {
  const lead = traceSupplyLead(board, doc, source, loads);
  // A diode belongs where the battery would be charged, also when the current of the board takes another way
  const charging = kind === 'diode' ? lead.charging : undefined;
  const { plusWay, input } = charging ?? lead;
  const order = LEAD_PARTS.map((p) => p.kind as string);
  const spec = LEAD_PARTS.find((p) => p.kind === kind)!;
  // There it stands behind the parts that lead past the diode of the lead: in front of them it would be in the way of both
  const past = charging?.plusWay.filter(({ stage }) => !lead.stages.some(({ ref }) => ref === stage.ref)) ?? [];
  const before = past.at(-1) ?? plusWay.filter(({ stage }) => order.includes(stage.kind) && order.indexOf(stage.kind) < order.indexOf(kind)).at(-1);
  const upstream = before ? doc.parts.find((p) => p.refDes === before.stage.ref) : source;
  const upstreamPin = before ? Object.entries(upstream?.pinNets ?? {}).find(([, net]) => net === before.net)?.[0] : '+';
  const net = upstreamPin && upstream?.pinNets[upstreamPin];
  if (!upstream || !upstreamPin || !net) return doc;

  const pos = spotBelow(doc, source);
  const added = addDiscretePart(doc, spec.partDefId, {
    params: {
      ...(kind === 'fuse' ? { fuseModel: pickFuse(loadMa).id } : kind === 'diode' ? { diodeType: '1N5819' } : {}),
      // The jack of the board is reached by a cable only, so its lead has no place on the Shield.
      ...(input?.connector === 'barrel-jack' ? { place: 'cable' } : {})
    },
    pinNets: { [spec.outPin]: net },
    ...(pos ? { workbenchPos: pos } : {})
  });
  // The net stays in the circuit, because the new part already uses it.
  const cut = disconnectCircuitPin(added.doc, upstream.id, upstreamPin);
  return connectPartPins(cut, upstream.id, upstreamPin, added.part.id, spec.inPin).doc;
}

/**
 * Puts the parts into the plus wire of a source: fuse, switch, diode, seen from the source. `boardMa` picks the fuse,
 * `loads` are the modules the source feeds.
 */
export function insertLeadParts(
  doc: CircuitDocument,
  board: BoardProfile,
  partId: string,
  kinds: ReadonlyArray<LeadPartKind>,
  boardMa = 0,
  loads: ReadonlyArray<SupplyLoad> = []
): CircuitDocument {
  const loadMa = computeSupplyStatuses(board, doc, boardMa, [], loads).find((s) => s.partId === partId)?.report?.loadMa ?? boardMa;
  let next = doc;
  for (const { kind } of LEAD_PARTS) {
    const source = next.parts.find((p) => p.id === partId);
    if (source && kinds.includes(kind)) next = insertLeadPart(next, board, source, kind, loadMa, loads);
  }
  return next;
}

/** Inputs of the board a Shield can feed through the pin headers. */
function shieldInputs(board: BoardProfile): BoardPowerInput[] {
  const reachable = headerNets(board);
  return (board.powerInputs ?? []).filter((i) => i.connector === 'pin-header' && reachable.has(resolveBoardNet(board, i.plusPin).id));
}

/** The connectors that make sense for a source without wires: an adapter brings its own plug. */
export function listShieldConnectors(doc: CircuitDocument, board: BoardProfile, partId: string): ShieldConnector[] {
  const source = doc.parts.find((p) => p.id === partId);
  if (!source || !isUnwiredSource(source) || shieldInputs(board).length === 0) return [];
  return source.partDefId === ADAPTER_PART_ID ? ['dc-jack'] : SHIELD_CONNECTORS.map((c) => c.partDefId);
}

/** The label above a turned part sits higher. */
export const TURNED_LABEL_ROOM = 12;

/** The pins of a connector look the same way as those of its source. Downwards, the minus wire would run behind the parts of the lead. */
export function turnOf(source: CircuitPartInstance, connector: ShieldConnector): number {
  return (source.rotation ?? 0) + (connector === 'dc-jack' ? 0 : 270);
}

/** Source, connector and lead on the Shield, up to one input of the board. */
function wireToInput(doc: CircuitDocument, board: BoardProfile, source: CircuitPartInstance, connector: ShieldConnector, input: BoardPowerInput, boardMa: number): CircuitDocument {
  const spec = SHIELD_CONNECTORS.find((c) => c.partDefId === connector)!;
  const plusPin = nearestHeaderPin(board, resolveBoardNet(board, input.plusPin).id, input.plusPin) ?? input.plusPin;
  const minusPin = nearestHeaderPin(board, resolveBoardNet(board, input.minusPin).id, plusPin) ?? input.minusPin;
  const plus = assignPartPinNet(doc, board, source.id, '+', { kind: 'board-pin', boardPinId: plusPin });
  const wired = assignPartPinNet(plus, board, source.id, '-', { kind: 'board-pin', boardPinId: minusPin });
  const rotation = turnOf(source, connector);
  const pos = spotBelow(wired, source, rotation ? TURNED_LABEL_ROOM : 0);
  const added = addDiscretePart(wired, connector, { ...(pos ? { workbenchPos: pos } : {}), rotation });
  const kinds: ReadonlyArray<LeadPartKind> = source.partDefId === ADAPTER_PART_ID ? ['diode'] : ['fuse', 'switch', 'diode'];
  const lead = insertLeadParts(added.doc, board, source.id, kinds, boardMa);
  const joined = connectPartPins(lead, source.id, '+', added.part.id, spec.plus).doc;
  return assignPartPinNet(joined, board, added.part.id, spec.minus, { kind: 'board-pin', boardPinId: minusPin });
}

/** Without an error first, then the longest time with full voltage. */
function rateReport(report: SupplyReport | undefined): number {
  if (!report || report.findings.some((f) => f.severity === 'error')) return -1;
  return report.source.kind === 'battery' ? report.cleanShare : 1;
}

/**
 * Wires a source without wires to a connector on the Shield, and from there through fuse, switch and diode to the input
 * of the board that suits it best. When none does, it takes the first one and the card says what is wrong.
 */
export function connectToShield(doc: CircuitDocument, board: BoardProfile, partId: string, connector: ShieldConnector, boardMa = 0): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  if (!source || !listShieldConnectors(doc, board, partId).includes(connector)) return doc;
  const ways = shieldInputs(board).map((input) => {
    const wired = wireToInput(doc, board, source, connector, input, boardMa);
    return { wired, rating: rateReport(computeSupplyStatuses(board, wired, boardMa, []).find((s) => s.partId === partId)?.report) };
  });
  return ways.reduce((best, way) => (way.rating > best.rating ? way : best)).wired;
}
