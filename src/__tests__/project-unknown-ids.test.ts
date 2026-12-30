// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: a file can name a net, a part, a pin or a footprint that does not exist, and any of its lists can be empty. Its fields have the
// right type, so it opens; the results, the sketch, the Shield and its files must cope with it. Only with an unknown board it does not
// open (unknown-board.test.ts, project-format.test.ts).
import { expect, it } from 'vitest';
import { boardOf } from '../boards';
import { buildSketchString } from '../core/codegen';
import { PROJECT_FORMAT } from '../core/format/project-format';
import type { ShapeInfo } from '../core/format/shape';
import { buildShieldManufacturingFiles, generateShieldKicadPcb } from '../core/shield';
import { projectStore } from '../store';
import { openProject } from '../store/project';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { startFresh } from './design-record/record';
import { placesOf, withValueAt } from './helpers/format-walk';
import { fullProject } from './helpers/full-project';
import { viaJson } from './helpers/project-file';
import { state } from './helpers/project-state';

const OTHER: Partial<Record<ShapeInfo['kind'], unknown>> = { id: 'nobody', list: [], record: {} };

async function useAll(file: unknown): Promise<void> {
  startFresh('kcomp-v2');
  await openProject(file);
  buildSketchString(state, projectStore.getDerived());
  const board = boardOf(state);
  const session = new ShieldSessionStore();
  session.hydrateForBoard(board);
  if (!session.doc) return;
  buildShieldManufacturingFiles(session.doc, board, { cachedIslands: session.pours?.islands, cachedPreflight: session.preflight });
  generateShieldKicadPcb(session.doc, board, session.pours ?? undefined);
}

it('a file that names something unknown, or nothing at all, breaks nothing', async () => {
  const project = viaJson(await fullProject());
  const tried = new Set<string>();
  const broken: string[] = [];
  for (const { keys, field, info } of placesOf(PROJECT_FORMAT, project)) {
    if (!(info.kind in OTHER) || field === 'nodes' || field.endsWith('boardId') || tried.has(field)) continue;
    tried.add(field);
    try {
      await useAll(withValueAt(project, keys, OTHER[info.kind]));
    } catch (err) {
      broken.push(`${field}: ${String(err)}`);
    }
  }
  expect(broken).toEqual([]);
  expect(tried.size).toBeGreaterThan(90);
}, 60_000);
