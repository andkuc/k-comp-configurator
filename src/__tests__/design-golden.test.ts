// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Every preset and every empty board against the files in `design-golden/` (#210): project file, results and sketches. They say
// what the app does today, right or wrong. A change somebody wants is a changed file in the same commit:
// `npx vitest run design-golden -u`, then read the diff.
import { readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listAllPresets, listBoards } from '../boards';
import { loadPreset, openProject } from '../store/project';
import { recordDesign, startFresh, type DesignRecord } from './design-record/record';
import { jsonText } from './helpers/json-text';
import { viaJson } from './helpers/project-file';

const GOLDEN_DIR = resolve(__dirname, 'design-golden');

const DESIGNS = [
  ...listAllPresets().map(({ boardId, id }) => ({ boardId, id, open: () => loadPreset(id) })),
  ...listBoards().map(({ id: boardId }) => ({ boardId, id: 'empty', open: async () => {} }))
];

async function record({ boardId, open }: Pick<(typeof DESIGNS)[number], 'boardId' | 'open'>): Promise<DesignRecord> {
  startFresh(boardId);
  await open();
  return recordDesign();
}

const filesOf = ({ project, results, sketches }: DesignRecord): [name: string, text: string][] => [
  ['project.kcomp.json', jsonText(project)],
  ['results.json', jsonText(results)],
  ...Object.entries(sketches)
];

describe('design golden files', () => {
  it.each(DESIGNS)('$boardId/$id', async (design) => {
    for (const [name, text] of filesOf(await record(design))) {
      await expect.soft(text, name).toMatchFileSnapshot(resolve(GOLDEN_DIR, design.boardId, design.id, name));
    }
  });

  it('none is left over from a preset, a board or a code profile that is gone', async () => {
    const wanted = new Set<string>();
    for (const design of DESIGNS) for (const [name] of filesOf(await record(design))) wanted.add(`${design.boardId}/${design.id}/${name}`);
    const files = readdirSync(GOLDEN_DIR, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    const paths = files.map((f) => relative(GOLDEN_DIR, resolve(f.parentPath, f.name)).replaceAll('\\', '/'));
    expect(paths.filter((path) => !wanted.has(path))).toEqual([]);
  });
});

describe('design record', () => {
  it.each(DESIGNS)('$boardId/$id: saved and opened again it is the same design', async (design) => {
    const before = await record(design);
    const file = viaJson({ ...before.project, appVersion: '0.5.0' });
    expect(await record({ boardId: design.boardId, open: async () => { await openProject(file); } })).toEqual(before);
  });

  it.each(DESIGNS)('$boardId/$id: as text nothing of it gets lost', async (design) => {
    const { project, results } = await record(design);
    expect(JSON.parse(jsonText({ project, results }))).toEqual({ project, results });
  });
});
