// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: a project from outside is read strictly. Every field of the format gets wrong values, one after the other. The fields come
// from the description of the format, and `tsc` compares that with the interfaces: nobody can forget to test a new one.
import { describe, expect, it } from 'vitest';
import { PROJECT_FORMAT, readProject } from '../core/format/project-format';
import type { ShapeInfo } from '../core/format/shape';
import { fieldsOf, placesOf, sampleOf, withValueAt, type Place } from './helpers/format-walk';
import { complaintAboutProject, projectFile } from './helpers/project-file';

const MARKUP = '"><img src=x onerror=alert(1)>';
const COMPLETE = sampleOf(PROJECT_FORMAT);
const PLACES = placesOf(PROJECT_FORMAT, COMPLETE);
const isContainer = ({ kind }: ShapeInfo): boolean => ['object', 'list', 'record', 'variants'].includes(kind);

/** Values that do not belong at a place of this kind. A text may be anything, and so may a parameter of a part. */
const WRONG: Readonly<Record<ShapeInfo['kind'], ReadonlyArray<unknown>>> = {
  text: [5, true, null, {}, ['a']],
  id: [MARKUP, "a'b", 'a b', 'a\nb', 'a*/b', 'a);', '', 'constructor', '__proto__', 'x'.repeat(121), 5, null, {}, []],
  number: [MARKUP, '5', '', null, true, {}, [5], Number.NaN, Number.POSITIVE_INFINITY],
  flag: [MARKUP, 'true', 0, 1, null, {}],
  value: [null, {}, [MARKUP], Number.NaN],
  color: [MARKUP, 'red', '#12', 'url(x)', 5, null],
  i2cAddress: [MARKUP, '0x3C;', '0x3C\nx', '60', '0x80', 60, {}],
  choice: [MARKUP, '', 'constructor', 99, null, {}],
  list: [MARKUP, 5, {}, { length: 1 }],
  record: [MARKUP, 5, []],
  object: [MARKUP, 5, []],
  variants: [MARKUP, 5, []],
  optional: [],
  orNull: []
};

/** What the reader says there. A table or an object of several kinds is asked for as `object`. */
const complaintAt = ({ path, info }: Place): string => `${path || ''}: ${info.kind === 'record' || info.kind === 'variants' ? 'object' : info.kind}`;

describe('a project from outside', () => {
  it('with every field of the format is taken as it is', () => {
    expect(readProject(COMPLETE)).toEqual(COMPLETE);
    expect(new Set(PLACES.filter((p) => !isContainer(p.info)).map((p) => p.field))).toEqual(new Set(fieldsOf(PROJECT_FORMAT).keys()));
    expect(PLACES.length).toBeGreaterThan(300);
  });

  it('is refused for a wrong value in any field, and the message names the place', () => {
    for (const place of PLACES) {
      for (const wrong of WRONG[place.info.kind]) {
        if (wrong === null && place.mayBeNull) continue;
        const said = complaintAboutProject(withValueAt(COMPLETE, place.keys, wrong));
        // The one list that must not be empty has a message of its own
        expect(said?.replace('filledList', 'list'), `${place.path || 'document'} = ${JSON.stringify(wrong)}`).toBe(complaintAt(place));
      }
    }
  });

  it('is refused when a field is missing, unless the format says it may', () => {
    for (const place of PLACES) {
      const key = place.keys.at(-1);
      if (typeof key !== 'string' || !PLACES.some((p) => p.info.kind === 'object' && p.path === parentPath(place))) continue;
      const said = complaintAboutProject(withValueAt(COMPLETE, place.keys, undefined));
      if (place.isOptional) expect(said, place.path).toBeNull();
      else expect(said, place.path).toMatch(new RegExp(`^${place.path.replace(/[[\].*+?]/g, '\\$&')}: `));
    }
  });

  it('may have any text where a person writes one', () => {
    const texts = PLACES.filter((p) => p.info.kind === 'text' || p.info.kind === 'value');
    const full = texts.reduce<unknown>((doc, { keys }) => withValueAt(doc, keys, `${MARKUP}\n*/`), COMPLETE);
    expect(readProject(full)).toEqual(full);
  });

  it('has tables whose keys are IDs', () => {
    for (const { path, keys, info, value } of PLACES) {
      if (info.kind !== 'record') continue;
      const [entry] = Object.values(value as object) as unknown[];
      for (const key of [MARKUP, 'constructor', '__proto__', '']) {
        const table = JSON.parse(`{${JSON.stringify(key)}: ${JSON.stringify(entry)}}`) as unknown;
        expect(complaintAboutProject(withValueAt(COMPLETE, keys, table)), `${path} ${key}`).toBe(`${path}[${JSON.stringify(key)}]: id`);
      }
    }
  });

  it('loses what the format does not know, and shares nothing with the value it came from', () => {
    const [node] = projectFile({ boardId: 'kcomp-v2' }).nodes;
    const raw = { ...projectFile({ boardId: 'kcomp-v2' }), extra: MARKUP, nodes: [{ ...node, extra: { deep: MARKUP } }] };
    const read = readProject(raw);
    expect(read).toEqual(projectFile({ boardId: 'kcomp-v2' }));
    expect(read.nodes[0].onboard).not.toBe(node.onboard);
  });

  // With these files a script ran in the page or in the exported guide, a sketch got another line of code, or the app did not start any more
  it.each<[place: string, wrong: unknown]>([
    ['circuit.customParts[0].paramsSchema[0].min', MARKUP],
    ['shield.parts[0].rotationDeg', MARKUP],
    ['shield.zones[0].priority', MARKUP],
    ['shield.graphics[0].rotationDeg', MARKUP],
    ['shield.rules.profileId', MARKUP],
    ['shield.parts[0].side', MARKUP],
    ['modules[0].i2cAddrOverride', '0x3C\nvoid x() {}'],
    ['modules[0].pinMap.KEY_0', { a: 1 }],
    ['modules[0].position', 'text'],
    ['circuit.parts[0]', null],
    ['circuit.nets[0]', null]
  ])('cannot do again what it did with %s', (place, wrong) => {
    const { keys, path } = PLACES.find((p) => p.path === `nodes[0].${place}`)!;
    expect(complaintAboutProject(withValueAt(COMPLETE, keys, wrong))).toContain(`${path}: `);
  });

  it('is an object with nodes in it', () => {
    for (const raw of [null, undefined, 5, 'text', [], [COMPLETE]]) expect(complaintAboutProject(raw)).toBe(': object');
    expect(complaintAboutProject({})).toBe('schema: choice');
    expect(complaintAboutProject({ ...projectFile({ boardId: 'kcomp-v2' }), nodes: [] })).toBe('nodes: filledList');
  });

  it.each(['circuit', 'shield'])('has a %s for the board of its node, or none (#244)', (field) => {
    const { keys, path } = PLACES.find((p) => p.path === `nodes[0].${field}.boardId`)!;
    expect(complaintAboutProject(withValueAt(COMPLETE, keys, 'esp32-s3-devkit'))).toBe(`${path}: choice`);
    expect(complaintAboutProject(withValueAt(COMPLETE, keys.slice(0, -1), null))).toBeNull();
  });
});

function parentPath({ path }: Place): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('.')));
}
