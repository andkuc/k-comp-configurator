// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Puts the divider of a battery measurement into the circuit and sizes it for the battery (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitPartInstance } from '../../types';
import { adcLimitV, computeSupplyStatuses, listMonitorTaps, readSupplySource } from '../power';
import { snapToE24 } from '../shield/patterns/e24';
import { addDiscretePart, assignPartPinNet, updateDiscretePartParams } from './circuit-ops';
import { headerNets, nearestHeaderPin } from './header-pins';
import { isOffBoardPart } from './parts-registry';
import { spotBelow } from './supply-ops';

/** A freshly charged pack may have more than its data sheet says, and resistors have a tolerance. */
const RESERVE = 1.1;
/** Small enough for the converter (it wants a source below 10 kΩ), large enough to cost less than 1 mA. */
const R2_OHM = 10_000;

/** Where the divider starts: behind switch and fuse, on the first net that a header pin or a part on the Shield carries. */
function findTapNet(doc: CircuitDocument, board: BoardProfile, source: CircuitPartInstance): string | null {
  const reachable = headerNets(board);
  const onShield = new Set(doc.parts.filter((p) => !isOffBoardPart(p, doc.customParts)).flatMap((p) => Object.values(p.pinNets)));
  return listMonitorTaps(board, doc, source).find((t) => t.isProtected && (reachable.has(t.netId) || onShield.has(t.netId)))?.netId ?? null;
}

function freshVolts(source: CircuitPartInstance): number {
  const read = readSupplySource(source)?.source;
  return read?.kind === 'battery' ? read.cells * read.cell.freshV : 0;
}

/** The upper resistor for a lower one, from the E24 series. Rounded up, so the pin gets less and never more. */
function upperOhm(source: CircuitPartInstance, limitV: number, r2Ohm: number): number {
  return snapToE24(r2Ohm * Math.max(0.1, (freshVolts(source) * RESERVE) / limitV - 1), 'ceil');
}

export function canMeasureBattery(doc: CircuitDocument, board: BoardProfile, partId: string): boolean {
  const source = doc.parts.find((p) => p.id === partId);
  return Boolean(source && freshVolts(source) > 0 && findTapNet(doc, board, source));
}

/** Two resistors from the battery to `adcPinId` and GND, and 100 nF at the pin. */
export function insertBatteryDivider(doc: CircuitDocument, board: BoardProfile, partId: string, adcPinId: string): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  const tapNet = source && findTapNet(doc, board, source);
  if (!source || !tapNet || !board.pins[adcPinId]) return doc;
  const tapPin = nearestHeaderPin(board, tapNet, adcPinId);
  const gndPin = nearestHeaderPin(board, 'NET_GND', adcPinId);
  const tap = tapPin ? ({ kind: 'board-pin', boardPinId: tapPin } as const) : ({ kind: 'net', netId: tapNet } as const);
  const adc = { kind: 'board-pin', boardPinId: adcPinId } as const;
  const gnd = gndPin ? ({ kind: 'board-pin', boardPinId: gndPin } as const) : ({ kind: 'net', netId: 'NET_GND' } as const);
  const parts: ReadonlyArray<{ readonly id: string; readonly params: Record<string, number>; readonly ends: ReadonlyArray<typeof tap | typeof gnd> }> = [
    { id: 'resistor', params: { resistanceOhm: upperOhm(source, adcLimitV(board), R2_OHM), tolerancePct: 1 }, ends: [tap, adc] },
    { id: 'resistor', params: { resistanceOhm: R2_OHM, tolerancePct: 1 }, ends: [adc, gnd] },
    { id: 'capacitor-ceramic', params: { capacitanceNf: 100 }, ends: [adc, gnd] }
  ];
  return parts.reduce((d, { id, params, ends }) => {
    const pos = spotBelow(d, source);
    const added = addDiscretePart(d, id, { params, ...(pos ? { workbenchPos: pos } : {}) });
    const first = assignPartPinNet(added.doc, board, added.part.id, '1', ends[0]);
    return assignPartPinNet(first, board, added.part.id, '2', ends[1]);
  }, doc);
}

/** Gives the upper resistor the value that fits the battery and the lower one. Several in parallel are left to the user. */
export function fitBatteryDivider(doc: CircuitDocument, board: BoardProfile, partId: string): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  const monitor = computeSupplyStatuses(board, doc, 0, []).find((s) => s.partId === partId)?.monitor;
  if (!source || monitor?.r1PartIds.length !== 1) return doc;
  return updateDiscretePartParams(doc, monitor.r1PartIds[0], { resistanceOhm: upperOhm(source, monitor.limitV, monitor.r2Ohm) });
}
