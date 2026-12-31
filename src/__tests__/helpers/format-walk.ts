// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Walks through a document along the description of its format, so a test reaches every field, also one that is new (#211)
import type { Shape, ShapeInfo } from '../../core/format/shape';

type Key = string | number;

export interface Place {
  readonly keys: ReadonlyArray<Key>;
  /** As the reader names it: `nodes[0].shield.parts[3].side`. */
  readonly path: string;
  /** The same for all entries of a list or a table: `nodes[].shield.parts[].side`, `nodes[].onboard.*`. */
  readonly field: string;
  readonly info: ShapeInfo;
  readonly value: unknown;
  readonly isOptional: boolean;
  readonly mayBeNull: boolean;
}

const under = (at: string, name: string): string => (at ? `${at}.${name}` : name);

/** Every place of `value`, from the document itself down to its texts and numbers. */
export function placesOf(shape: Shape<unknown>, value: unknown, at: Omit<Place, 'info' | 'value' | 'isOptional' | 'mayBeNull'> = { keys: [], path: '', field: '' }): Place[] {
  let info = shape.info;
  let isOptional = false;
  let mayBeNull = false;
  while (info.kind === 'optional' || info.kind === 'orNull') {
    isOptional ||= info.kind === 'optional';
    mayBeNull ||= info.kind === 'orNull';
    info = info.of.info;
  }
  const here: Place = { ...at, info, value, isOptional, mayBeNull };
  if (value === undefined) return [];
  if (value === null) return [here];
  const inside = (part: Shape<unknown>, key: Key, path: string, field: string): Place[] =>
    placesOf(part, (value as Record<Key, unknown>)[key], { keys: [...at.keys, key], path, field });
  switch (info.kind) {
    case 'object':
      return [here, ...Object.entries(info.fields).flatMap(([name, part]) => inside(part, name, under(at.path, name), under(at.field, name)))];
    case 'list': {
      const { of } = info;
      return [here, ...(value as unknown[]).flatMap((_, i) => inside(of, i, `${at.path}[${i}]`, `${at.field}[]`))];
    }
    case 'record': {
      const { of } = info;
      return [here, ...Object.keys(value).flatMap((key) => inside(of, key, under(at.path, key), under(at.field, '*')))];
    }
    case 'variants': {
      const kind = (value as Record<string, string>)[info.key];
      return placesOf(info.cases[kind], value, { ...at, field: `${at.field}<${kind}>` });
    }
    default:
      return [here];
  }
}

/** All fields a format has, whether a document uses them or not: `nodes[].shield.parts[].side` → its kind. */
export function fieldsOf(shape: Shape<unknown>, field = ''): Map<string, ShapeInfo> {
  const { info } = shape;
  switch (info.kind) {
    case 'optional':
    case 'orNull':
      return fieldsOf(info.of, field);
    case 'object':
      return new Map(Object.entries(info.fields).flatMap(([name, part]) => [...fieldsOf(part, under(field, name))]));
    case 'list':
      return fieldsOf(info.of, `${field}[]`);
    case 'record':
      return fieldsOf(info.of, under(field, '*'));
    case 'variants':
      return new Map(Object.entries(info.cases).flatMap(([kind, part]) => [...fieldsOf(part, `${field}<${kind}>`)]));
    default:
      return new Map([[field, info]]);
  }
}

/** A copy of the document with another value at this place; `undefined` takes the field away. */
export function withValueAt<T>(doc: T, keys: ReadonlyArray<Key>, value: unknown): T {
  if (!keys.length) return value as T;
  const [key, ...rest] = keys;
  const copy = (Array.isArray(doc) ? [...doc] : { ...doc }) as Record<Key, unknown>;
  const next = withValueAt(copy[key], rest, value);
  if (next === undefined && !Array.isArray(copy)) delete copy[key];
  else copy[key] = next;
  return copy as T;
}

/** Values in which every field of the format is there, made from the description alone, so they mean nothing. Several only where there are several kinds of something. */
function samplesOf({ info }: Shape<unknown>): unknown[] {
  switch (info.kind) {
    case 'text': return ['Some text'];
    case 'id': return ['some-id'];
    case 'number': return [12.5];
    case 'flag': return [true];
    case 'value': return [7];
    case 'color': return ['#1e293b'];
    case 'i2cAddress': return ['0x3C'];
    case 'choice': return [info.choices[0]];
    case 'optional':
    case 'orNull': return samplesOf(info.of);
    case 'list': return [samplesOf(info.of)];
    case 'record': return [Object.fromEntries(samplesOf(info.of).map((v, i) => [`KEY_${i}`, v]))];
    case 'object': {
      const fields = Object.entries(info.fields).map(([name, part]) => ({ name, samples: samplesOf(part) }));
      const kinds = Math.max(1, ...fields.map(({ samples }) => samples.length));
      return Array.from({ length: kinds }, (_, i) => Object.fromEntries(fields.map(({ name, samples }) => [name, samples[i % samples.length]])));
    }
    case 'variants': return Object.values(info.cases).flatMap(samplesOf);
  }
}

/** One document with every field of the format: its lists hold something of each kind. */
export const sampleOf = (shape: Shape<unknown>): unknown => samplesOf(shape)[0];
