// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Circuit part → source: reads the parameters of the parts "battery" and "dc-adapter" (100% DOM-Free)
import type { CellChemistry, CellSize, CircuitPartInstance, PlacedShieldPart, SupplySource } from '../../types';
import { getCellModel } from './cells';

export const BATTERY_PART_ID = 'battery';
export const ADAPTER_PART_ID = 'dc-adapter';

export const CELL_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12] as const;
export const ADAPTER_VOLTS = [5, 6, 7.5, 9, 12] as const;

type Params = CircuitPartInstance['params'];

export interface BatteryParams {
  readonly cellType: CellSize;
  readonly chemistry: CellChemistry;
  /** Cells in series. A 9 V block is always a single one, but the number is kept for the way back to AA. */
  readonly cells: number;
  /** 0 = value of the data sheet or of the estimate. */
  readonly measuredMa: number;
  readonly capacityMah: number;
  readonly cellMilliohm: number;
}

export interface AdapterParams {
  readonly volts: number;
  readonly maxMa: number;
  readonly measuredMa: number;
}

function numberIn(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : fallback;
}

function nearest(choices: ReadonlyArray<number>, raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return choices.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best));
}

export function readBatteryParams(params: Params): BatteryParams {
  const cellType: CellSize = params.cellType === 'AAA' || params.cellType === '9V' ? params.cellType : 'AA';
  return {
    cellType,
    chemistry: getCellModel(cellType, params.chemistry === 'nimh' ? 'nimh' : 'alkaline').chemistry,
    cells: nearest(CELL_COUNTS, params.cells, 6),
    measuredMa: numberIn(params.measuredMa, 0.1, 5000, 0),
    capacityMah: numberIn(params.capacityMah, 10, 20_000, 0),
    cellMilliohm: numberIn(params.cellMilliohm, 1, 20_000, 0)
  };
}

export function readAdapterParams(params: Params): AdapterParams {
  return {
    volts: nearest(ADAPTER_VOLTS, params.volts, 9),
    maxMa: numberIn(params.maxMa, 50, 10_000, 1000),
    measuredMa: numberIn(params.measuredMa, 0.1, 5000, 0)
  };
}

export function isSourcePart(part: { readonly partDefId?: string }): boolean {
  return part.partDefId === BATTERY_PART_ID || part.partDefId === ADAPTER_PART_ID;
}

/** The source a circuit part stands for, with the user's own values in place of those of the data sheet. */
export function readSupplySource(
  part: Pick<CircuitPartInstance, 'partDefId' | 'params'>
): { readonly source: SupplySource; readonly measuredMa: number } | null {
  if (part.partDefId === ADAPTER_PART_ID) {
    const { volts, maxMa, measuredMa } = readAdapterParams(part.params);
    return { source: { kind: 'adapter', volts, maxMa }, measuredMa };
  }
  if (part.partDefId !== BATTERY_PART_ID) return null;
  const p = readBatteryParams(part.params);
  const model = getCellModel(p.cellType, p.chemistry);
  const cell = {
    ...model,
    milliohm: p.cellMilliohm || model.milliohm,
    capacity: p.capacityMah ? ([[1, p.capacityMah]] as const) : model.capacity
  };
  return { source: { kind: 'battery', cell, cells: p.cellType === '9V' ? 1 : p.cells }, measuredMa: p.measuredMa };
}

/** Nominal voltage each source with a grounded minus puts on its plus net, for the DC view of the schematic. */
export function sourceNetVoltages(
  parts: ReadonlyArray<Pick<PlacedShieldPart, 'partDefId' | 'electricalParams' | 'padNets'>>
): Array<[netId: string, volts: number]> {
  return parts.flatMap((p): Array<[string, number]> => {
    if (!p.partDefId || p.padNets['-'] !== 'NET_GND' || !p.padNets['+']) return [];
    const source = readSupplySource({ partDefId: p.partDefId, params: p.electricalParams ?? {} })?.source;
    if (!source) return [];
    return [[p.padNets['+'], source.kind === 'adapter' ? source.volts : source.cells * source.cell.nominalV]];
  });
}
