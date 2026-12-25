// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sources as circuit parts: battery, DC adapter and the ready-made choices of the parts list (100% DOM-Free)
import { PART_SCHEMA_ID, type CircuitDocument, type CircuitPartInstance, type DiscretePartDef } from '../../types';
import { ADAPTER_PART_ID, ADAPTER_VOLTS, BATTERY_PART_ID, CELL_COUNTS } from '../power';

const SOURCE_PINS: DiscretePartDef['pins'] = [
  { id: '+', name: 'Plus (+)', electricalRole: 'vcc' },
  { id: '-', name: 'Minus (−)', electricalRole: 'gnd' }
];

/** 0 stands for "take the estimate or the data sheet", so an emptied field goes back to it. */
const MEASURED_MA = {
  key: 'measuredMa', label: 'Measured current', labelKey: 'supply.measuredMa', kind: 'number', unit: 'mA',
  min: 0, max: 5000, step: 1, defaultValue: 0, zeroIsAuto: true, minLevel: 'professional'
} as const;

const ONLY_ROUND_CELLS = { hiddenWhen: { key: 'cellType', equals: '9V' } } as const;

export const POWER_PARTS: ReadonlyArray<DiscretePartDef> = [
  {
    schema: PART_SCHEMA_ID,
    id: BATTERY_PART_ID,
    name: 'Battery',
    nameKey: 'supply.battery',
    category: 'power',
    refPrefix: 'BT',
    modelKind: 'source',
    graphicKind: 'battery',
    polarized: true,
    offBoard: true,
    pins: SOURCE_PINS,
    paramsSchema: [
      {
        key: 'cellType', label: 'Size', labelKey: 'supply.cellType', kind: 'select', defaultValue: 'AA',
        options: [
          { value: 'AA', label: 'AA' },
          { value: 'AAA', label: 'AAA' },
          { value: '9V', label: '9 V' }
        ]
      },
      {
        key: 'cells', label: 'Cells in series', labelKey: 'supply.cells', kind: 'select', defaultValue: 6,
        options: CELL_COUNTS.map((n) => ({ value: String(n), label: String(n) })),
        ...ONLY_ROUND_CELLS
      },
      {
        key: 'chemistry', label: 'Kind', labelKey: 'supply.chemistry', kind: 'select', defaultValue: 'alkaline', minLevel: 'professional',
        options: [
          { value: 'alkaline', label: 'Alkaline (1.5 V)', labelKey: 'supply.alkaline' },
          { value: 'nimh', label: 'Rechargeable, NiMH (1.2 V)', labelKey: 'supply.nimh' }
        ],
        ...ONLY_ROUND_CELLS
      },
      MEASURED_MA,
      {
        key: 'capacityMah', label: 'Own capacity', labelKey: 'supply.capacityMah', kind: 'number', unit: 'mAh',
        min: 0, max: 20_000, step: 50, defaultValue: 0, zeroIsAuto: true, minLevel: 'professional'
      },
      {
        key: 'cellMilliohm', label: 'Internal resistance per cell', labelKey: 'supply.cellMilliohm', kind: 'number', unit: 'mΩ',
        min: 0, max: 20_000, step: 10, defaultValue: 0, zeroIsAuto: true, minLevel: 'professional'
      }
    ],
    defaultParams: { cellType: 'AA', cells: 6, chemistry: 'alkaline', measuredMa: 0, capacityMah: 0, cellMilliohm: 0 },
    defaultValueLabel: '6× AA',
    supportedPackages: [],
    defaultPackageId: ''
  },
  {
    schema: PART_SCHEMA_ID,
    id: ADAPTER_PART_ID,
    name: 'Power adapter',
    nameKey: 'supply.adapter',
    category: 'power',
    refPrefix: 'PS',
    modelKind: 'source',
    graphicKind: 'dc-adapter',
    polarized: true,
    offBoard: true,
    pins: SOURCE_PINS,
    paramsSchema: [
      {
        key: 'volts', label: 'Voltage', labelKey: 'supply.volts', kind: 'select', defaultValue: 9,
        options: ADAPTER_VOLTS.map((v) => ({ value: String(v), label: `${v} V` }))
      },
      {
        key: 'maxMa', label: 'Largest current', labelKey: 'supply.maxMa', kind: 'number', unit: 'mA',
        min: 50, max: 10_000, step: 100, defaultValue: 1000
      },
      MEASURED_MA
    ],
    defaultParams: { volts: 9, maxMa: 1000, measuredMa: 0 },
    defaultValueLabel: '9 V DC',
    supportedPackages: [],
    defaultPackageId: ''
  }
];

/** A list entry that is a part with set parameters, e.g. `battery:6xAA` or `battery:9V`. */
export interface PartChoice {
  readonly partDefId: string;
  readonly params: CircuitPartInstance['params'];
}

export const QUICK_SOURCES: ReadonlyArray<string> = ['battery:9V', 'battery:6xAA', 'battery:8xAA', ADAPTER_PART_ID];

export function packChoiceId(cells: number, cellType: 'AA' | 'AAA'): string {
  return `${BATTERY_PART_ID}:${cells}x${cellType}`;
}

/** Every other ID is the ID of a part and stays as it is. */
export function resolvePartChoice(id: string): PartChoice {
  if (id === `${BATTERY_PART_ID}:9V`) return { partDefId: BATTERY_PART_ID, params: { cellType: '9V' } };
  const pack = /^battery:(\d+)x(AAA?)$/.exec(id);
  return pack ? { partDefId: BATTERY_PART_ID, params: { cellType: pack[2], cells: Number(pack[1]) } } : { partDefId: id, params: {} };
}

/** The parts of a circuit that belong on a Shield: everything but sources, with the nets that only sources use removed. */
export function withoutOffBoardParts(doc: CircuitDocument, isOffBoard: (part: CircuitPartInstance) => boolean): CircuitDocument {
  const parts = doc.parts.filter((p) => !isOffBoard(p));
  if (parts.length === doc.parts.length) return doc;
  const kept = new Set(parts.flatMap((p) => Object.values(p.pinNets)));
  return { ...doc, parts, nets: doc.nets.filter((n) => kept.has(n.id)) };
}
