// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Sources, the fuse and the connectors of a lead as circuit parts, and the ready-made choices of the parts list (100% DOM-Free)
import { PART_SCHEMA_ID, type CircuitPartInstance, type DiscretePartDef } from '../../types';
import { ADAPTER_PART_ID, ADAPTER_VOLTS, BATTERY_PART_ID, CELL_COUNTS, FUSE_MODELS, FUSE_PART_ID } from '../power';
import { DC_JACK_FOOTPRINT_ID, fuseFootprintId, xhFootprintId, type XhPinCount } from '../shield/footprints-power';

const SOURCE_PINS: DiscretePartDef['pins'] = [
  { id: '+', name: 'Plus (+)', electricalRole: 'vcc' },
  { id: '-', name: 'Minus (−)', electricalRole: 'gnd' }
];

/** 0 stands for "take the estimate or the data sheet", so an emptied field goes back to it. */
const MEASURED_MA = {
  key: 'measuredMa', label: 'Measured current', labelKey: 'supply.measuredMa', kind: 'number', unit: 'mA',
  min: 0, max: 5000, step: 1, defaultValue: 0, zeroIsAuto: true, minLevel: 'professional'
} as const;

/** For parts of a lead. Without the parameter a part goes on the Shield, as it always did. */
export const LEAD_PLACE = {
  key: 'place', label: 'Place', labelKey: 'supply.place', kind: 'select', defaultValue: 'shield', onlyAt: 'lead',
  options: [
    { value: 'shield', label: 'On the Shield', labelKey: 'supply.placeShield' },
    { value: 'cable', label: 'In the cable', labelKey: 'supply.placeCable' }
  ]
} as const;

/** For connectors. Without a load, a part does not have the parameter at all. */
export const LOAD_CURRENT = {
  key: 'loadMa', label: 'Largest current of the load', labelKey: 'supply.loadMa', kind: 'number', unit: 'mA',
  min: 0, max: 10_000, step: 100, defaultValue: 0, minLevel: 'professional', onlyAt: 'load'
} as const;

/** The largest current of the load at a connector (mA), 0 without one. */
export const loadMaOf = ({ params }: Pick<CircuitPartInstance, 'params'>): number =>
  Math.min(LOAD_CURRENT.max, Math.max(0, Math.round(Number(params[LOAD_CURRENT.key])) || 0));

export const isInCable = (params: CircuitPartInstance['params']): boolean => params.place === 'cable';

export const XH_PIN_COUNTS: ReadonlyArray<XhPinCount> = [2, 3, 4];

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
  },
  {
    schema: PART_SCHEMA_ID,
    id: FUSE_PART_ID,
    name: 'Resettable Fuse (PPTC)',
    nameKey: 'supply.fuse',
    category: 'passive',
    refPrefix: 'F',
    modelKind: 'fuse',
    graphicKind: 'fuse',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'passive' },
      { id: '2', name: 'Pin 2', electricalRole: 'passive' }
    ],
    paramsSchema: [
      {
        key: 'fuseModel', label: 'Current', labelKey: 'supply.fuseModel', kind: 'select', defaultValue: FUSE_MODELS[0].id,
        options: FUSE_MODELS.map((m) => ({ value: m.id, label: `${m.holdMa / 1000} A (${m.id})` }))
      },
      LEAD_PLACE
    ],
    defaultParams: { fuseModel: FUSE_MODELS[0].id },
    defaultValueLabel: 'PPTC 0.5 A',
    supportedPackages: FUSE_MODELS.map((m) => fuseFootprintId(m.id)),
    defaultPackageId: fuseFootprintId(FUSE_MODELS[0].id)
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'jst-xh',
    name: 'JST XH (RM 2.5)',
    category: 'connector',
    refPrefix: 'J',
    modelKind: 'connector',
    graphicKind: 'jst-xh',
    pins: [
      { id: '1', name: 'Pin 1', electricalRole: 'io' },
      { id: '2', name: 'Pin 2', electricalRole: 'io' }
    ],
    paramsSchema: [
      { key: 'pinCount', label: 'Poles', kind: 'select', defaultValue: '2', options: XH_PIN_COUNTS.map((n) => ({ value: String(n), label: `${n}-Pin (RM 2.5 mm)` })) },
      LOAD_CURRENT
    ],
    defaultParams: { pinCount: 2 },
    defaultValueLabel: 'XH 2P',
    supportedPackages: XH_PIN_COUNTS.map(xhFootprintId),
    defaultPackageId: xhFootprintId(2)
  },
  {
    schema: PART_SCHEMA_ID,
    id: 'dc-jack',
    name: 'DC Jack 5.5 × 2.1 mm',
    nameKey: 'supply.dcJack',
    category: 'connector',
    refPrefix: 'J',
    modelKind: 'connector',
    graphicKind: 'dc-jack',
    polarized: true,
    pins: SOURCE_PINS,
    paramsSchema: [],
    defaultParams: {},
    defaultValueLabel: 'DC 5.5/2.1',
    supportedPackages: [DC_JACK_FOOTPRINT_ID],
    defaultPackageId: DC_JACK_FOOTPRINT_ID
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
