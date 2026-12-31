// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The circuit in a project file (`kcomp-circuit/1`), field by field
import { CIRCUIT_SCHEMA_ID, type CircuitDocument, type CircuitNetDef, type CircuitPartInstance, type CircuitWire, type LaidWire, type PartPin } from '../../types';
import { FOOTPRINT_FORMAT, PART_FORMAT } from './part-format';
import { choice, exactly, id, list, number, object, optional, orNull, record, text, value, variants, type Shape } from './shape';

const POINT = object<{ readonly x: number; readonly y: number }>({ x: number(), y: number() });

type Wire<K extends CircuitWire['kind']> = Extract<CircuitWire, { readonly kind: K }>;
const PIN = object<PartPin>({ partId: id(), pinId: id() });
const WIRE = variants<CircuitWire, 'kind'>('kind', {
  board: object<Wire<'board'>>({ kind: exactly('board'), from: PIN, boardPinId: id() }),
  internal: object<Wire<'internal'>>({ kind: exactly('internal'), from: PIN, to: PIN })
});

export const NET_KIND = choice<CircuitNetDef['kind']>({ power: true, gnd: true, i2c: true, uart: true, reset: true, signal: true });

export const CIRCUIT_FORMAT: Shape<CircuitDocument> = object<CircuitDocument>({
  schema: exactly(CIRCUIT_SCHEMA_ID),
  boardId: id(),
  parts: list(object<CircuitPartInstance>({
    id: id(),
    refDes: text(),
    partDefId: id(),
    valueLabel: text(),
    params: record(value()),
    pinNets: record(id()),
    preferredPackageId: optional(id()),
    workbenchPos: optional(orNull(POINT)),
    rotation: optional(number())
  })),
  nets: list(object<CircuitNetDef>({
    id: id(),
    label: text(),
    kind: NET_KIND,
    scope: choice({ board: true, 'circuit-internal': true }),
    boardPinIds: list(id()),
    nominalVoltageV: optional(number())
  })),
  customParts: optional(list(PART_FORMAT)),
  customFootprints: optional(list(FOOTPRINT_FORMAT)),
  laidWires: optional(list(object<LaidWire>({ wire: WIRE, corners: list(POINT) })))
});
