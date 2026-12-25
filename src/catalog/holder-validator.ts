// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Headless Validator for catalog/holders/<id>.json (kcomp-holder/1)
import { HOLDER_SCHEMA_ID } from '../types';

type Json = Record<string, unknown>;

const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEYS = new Set([
  '$schema', 'schema', 'id', 'maker', 'model', 'cell', 'cells', 'layout', 'lengthMm', 'widthMm', 'trayHeightMm',
  'holes', 'connection', 'exit', 'pins', 'source'
]);
const HOLE_KEYS = new Set(['diameterMm', 'countersinkMm', 'count', 'pattern', 'distanceMm', 'acrossMm', 'edgeMm', 'points']);
/** What each pattern needs, and nothing else may be there. */
const PATTERN_NEEDS: Readonly<Record<string, ReadonlyArray<string>>> = {
  row: ['distanceMm', 'edgeMm'],
  cross: ['distanceMm', 'edgeMm'],
  rect: ['distanceMm', 'acrossMm', 'edgeMm'],
  free: ['points']
};

const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
const isPoint = (v: unknown, xMax: number, yMax: number): boolean =>
  Array.isArray(v) && v.length === 2 && inRange(v[0], 0, xMax) && inRange(v[1], 0, yMax);

function checkHoles(holes: unknown, lengthMm: number, widthMm: number): string[] {
  if (holes === undefined) return [];
  if (!isRecord(holes)) return ['holes: must be an object'];
  const errors = Object.keys(holes).filter((k) => !HOLE_KEYS.has(k)).map((k) => `holes.${k}: unknown field`);
  if (!inRange(holes.diameterMm, 0.5, 10)) errors.push('holes.diameterMm: 0.5 to 10');
  if (holes.countersinkMm !== undefined && !inRange(holes.countersinkMm, 1, 20)) errors.push('holes.countersinkMm: 1 to 20');
  const given = ['distanceMm', 'acrossMm', 'edgeMm', 'points'].filter((k) => holes[k] !== undefined);
  if (holes.pattern === undefined) {
    if (given.length > 0) errors.push(`holes: ${given.join(', ')} without a pattern`);
    if (!Number.isInteger(holes.count) || !inRange(holes.count, 1, 6)) errors.push('holes.count: needed (1 to 6) as long as the positions are not known');
    return errors;
  }
  if (holes.count !== undefined) errors.push('holes.count: only without a pattern');
  if (typeof holes.pattern !== 'string' || !Object.hasOwn(PATTERN_NEEDS, holes.pattern)) return [...errors, 'holes.pattern: row, cross, rect or free'];
  const needs = PATTERN_NEEDS[holes.pattern];
  errors.push(...needs.filter((k) => holes[k] === undefined).map((k) => `holes.${k}: needed for "${String(holes.pattern)}"`));
  errors.push(...given.filter((k) => !needs.includes(k)).map((k) => `holes.${k}: has no meaning for "${String(holes.pattern)}"`));
  const alongMax = holes.pattern === 'cross' ? widthMm : lengthMm;
  if (holes.distanceMm !== undefined && !inRange(holes.distanceMm, 1, alongMax)) errors.push('holes.distanceMm: larger than the holder');
  if (holes.acrossMm !== undefined && !inRange(holes.acrossMm, 1, widthMm)) errors.push('holes.acrossMm: larger than the holder');
  if (holes.edgeMm !== undefined && !inRange(holes.edgeMm, 0, lengthMm)) errors.push('holes.edgeMm: outside the holder');
  if (holes.points !== undefined) {
    const points = holes.points;
    if (!Array.isArray(points) || points.length < 1 || points.length > 6 || !points.every((p) => isPoint(p, lengthMm, widthMm))) {
      errors.push('holes.points: one to six points [x, y] within the holder');
    }
  }
  return errors;
}

function checkLayout(preset: Json): string[] {
  const layout = preset.layout;
  if (!isRecord(layout)) return ['layout: must be an object'];
  const { columns, layers, inLine } = layout;
  if (!inRange(columns, 1, 12) || !Number.isInteger(columns)) return ['layout.columns: 1 to 12'];
  if ((layers !== 1 && layers !== 2) || (inLine !== 1 && inLine !== 2)) return ['layout: layers and inLine are 1 or 2'];
  return typeof preset.cells === 'number' && columns * layers * inLine < preset.cells ? ['layout: has fewer places than cells'] : [];
}

function checkSource(source: unknown): string[] {
  if (!isRecord(source)) return ['source: every preset names where its values come from'];
  const errors: string[] = [];
  if (!isText(source.title)) errors.push('source.title: required');
  if (typeof source.readOn !== 'string' || !DAY_RE.test(source.readOn)) errors.push('source.readOn: day as YYYY-MM-DD');
  if (source.url !== undefined && !(typeof source.url === 'string' && source.url.startsWith('https://'))) errors.push('source.url: https address');
  return errors;
}

/** Everything that is wrong with a preset; empty for a good one. */
export function validateHolderPreset(input: unknown, expectedId?: string): string[] {
  if (!isRecord(input)) return ['root must be an object'];
  const errors = Object.keys(input).filter((k) => !KEYS.has(k)).map((k) => `${k}: unknown field`);
  if (input.schema !== HOLDER_SCHEMA_ID) errors.push(`schema: expected "${HOLDER_SCHEMA_ID}"`);
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) errors.push('id: lowercase letters, digits and hyphens');
  else if (expectedId && input.id !== expectedId) errors.push(`id: "${input.id}" does not match the file "${expectedId}"`);
  if (!isText(input.maker)) errors.push('maker: required');
  if (!isText(input.model)) errors.push('model: required');
  if (input.cell !== 'AA' && input.cell !== 'AAA' && input.cell !== '9V') errors.push('cell: AA, AAA or 9V');
  if (!inRange(input.cells, 1, 12) || !Number.isInteger(input.cells)) errors.push('cells: 1 to 12');
  errors.push(...checkLayout(input), ...checkSource(input.source));
  for (const [key, max] of [['lengthMm', 300], ['widthMm', 300], ['trayHeightMm', 100]] as const) {
    if (!inRange(input[key], 5, max)) errors.push(`${key}: 5 to ${max}`);
  }
  const [lengthMm, widthMm] = [Number(input.lengthMm), Number(input.widthMm)];
  errors.push(...checkHoles(input.holes, lengthMm, widthMm));
  if (input.connection !== undefined && !['wires', 'studs', 'plug', 'pins'].includes(String(input.connection))) errors.push('connection: wires, studs, plug or pins');
  if (input.exit !== undefined && !['left', 'right', 'top', 'bottom'].includes(String(input.exit))) errors.push('exit: left, right, top or bottom');
  const pins = input.pins;
  if (pins !== undefined && !(isRecord(pins) && inRange(pins.drillMm, 0.5, 5) && isPoint(pins.plus, lengthMm, widthMm) && isPoint(pins.minus, lengthMm, widthMm))) {
    errors.push('pins: drillMm, plus and minus within the holder');
  }
  if (input.connection === 'pins' && pins === undefined) errors.push('pins: needed for the connection "pins"');
  return errors;
}
