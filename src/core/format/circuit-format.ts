// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The circuit in a project file (`kcomp-circuit/1`), field by field
import { CIRCUIT_SCHEMA_ID, type CircuitDocument, type CircuitNetDef, type CircuitPartInstance, type CircuitPatternRecord } from '../../types';
import { FOOTPRINT_FORMAT, PART_FORMAT } from './part-format';
import { choice, exactly, id, list, number, object, optional, orNull, record, text, value, type Shape } from './shape';

const POINT = object<{ readonly x: number; readonly y: number }>({ x: number(), y: number() });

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
    patternInstanceId: optional(id()),
    workbenchPos: optional(orNull(POINT)),
    rotation: optional(number()),
    wireWaypoints: optional(record(list(POINT)))
  })),
  patterns: list(object<CircuitPatternRecord>({
    id: id(),
    patternId: id(),
    label: text(),
    boundBoardPins: record(id()),
    params: record(value()),
    partIds: list(id())
  })),
  nets: list(object<CircuitNetDef>({
    id: id(),
    label: text(),
    kind: NET_KIND,
    scope: choice({ board: true, 'circuit-internal': true }),
    boardPinIds: list(id()),
    maxCurrentMa: optional(number()),
    nominalVoltageV: optional(number())
  })),
  customParts: optional(list(PART_FORMAT)),
  customFootprints: optional(list(FOOTPRINT_FORMAT))
});
