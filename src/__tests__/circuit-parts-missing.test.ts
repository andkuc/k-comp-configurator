// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #242: what a circuit part is, the app only learns with the code for circuits. When that cannot be loaded, for example without a
// connection, a project with a circuit does not open, like one without the picture of its board. Nothing gets lost by that.
import { beforeEach, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { appBus, READING_MS } from '../store/bus';
import { openProject } from '../store/project';
import type { CircuitDocument } from '../types';
import { openDraft } from '../ui/draft';
import { startApp, toasts } from './helpers/project-app';
import { projectFile } from './helpers/project-file';
import { state } from './helpers/project-state';

vi.mock('../core/circuit/fit-circuit', () => { throw new Error('offline'); });

const BOARD = 'kcomp-v2';
const circuit: CircuitDocument = {
  schema: 'kcomp-circuit/1',
  boardId: BOARD,
  parts: [{ id: 'r1', refDes: 'R1', partDefId: 'resistor', valueLabel: '', params: {}, pinNets: { '1': 'NET_GND' } }],
  nets: [{ id: 'NET_GND', label: 'GND', kind: 'gnd', scope: 'board', boardPinIds: ['GND'] }]
};
const withCircuit = projectFile({ boardId: BOARD, circuit }, { name: 'With a circuit' });
const without = projectFile({ boardId: BOARD, circuit: { ...circuit, parts: [], nets: [] } }, { name: 'Without' });
const messages = (): string[] => toasts.map(({ msg }) => msg);

beforeEach(async () => {
  await startApp(BOARD);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

it('a project with a circuit does not open, the user learns why, and the open one stays', async () => {
  await openProject(without);
  expect(await openProject(withCircuit)).toEqual({ loaded: false, notes: [] });
  expect(messages()).toEqual([t('toast.circuitPartsMissing')]);
  expect(state.projectName).toBe('Without');
});

it('the reason stays long enough to read what to do (#245)', async () => {
  const shownFor: Array<number | undefined> = [];
  const off = appBus.on('ui:toast', ({ opts }) => { shownFor.push(opts?.duration); });
  await openProject(withCircuit);
  off();
  expect(shownFor).toEqual([READING_MS]);
});

it('a draft says that it is still there', async () => {
  localStorage.setItem('kcomp_autosave_v1', JSON.stringify(withCircuit));
  expect(await openDraft()).toEqual({ loaded: false, notes: [], problem: t('open.draftWaits') });
});

it('whoever opens another project in the meantime has that one, and hears nothing of the first', async () => {
  const first = openProject(withCircuit);
  expect(await openProject(without)).toEqual({ loaded: true, notes: [] });
  expect(await first).toEqual({ loaded: false, notes: [] });
  expect([state.projectName, messages()]).toEqual(['Without', []]);
});
