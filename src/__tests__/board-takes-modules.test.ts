// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #224: which modules a board takes is one rule. The catalog, a click, a preset and a file from somewhere else all go by it, and
// what is left out is said, together with the message that the project is open (#207).
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, boardSupportsExternalModules, getBoardPresets, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { encodeDocumentToHashPayload } from '../core/document';
import { getCompDef, getDisplayLabel, getModuleRefusal, planComponentInstance } from '../core/hardware';
import { t } from '../i18n';
import { addComponent, openProject, performUndo, type OpenedProject } from '../store/project';
import type { PlacedModuleRecord, ProjectDocument } from '../types';
import { openDraft } from '../ui/draft';
import { NOT_OPENED } from '../ui/open-outcome';
import { announceStartupProject } from '../ui/project-actions';
import { openShareLink } from '../ui/share-link';
import { emptyDesign } from './helpers/design';
import { byId, startApp, toasts } from './helpers/project-app';
import { projectFile } from './helpers/project-file';
import { modules } from './helpers/project-steps';
import { until } from './helpers/waiting';

const BUDDY = 'tinyarcbuddy';
const ESP = 'esp32-s3-devkit';
const SLOT_MODULES = CATALOG.components.filter((def) => def.onboardWirelessSlot).map((def) => def.id);

const names = (...compIds: string[]): string => compIds.map((id) => getDisplayLabel(getCompDef(id))).join(', ');
const fileWith = (boardId: string, ...compIds: string[]): ProjectDocument =>
  projectFile({ boardId, modules: compIds.map((compId): PlacedModuleRecord => ({ compId, pinMap: {} })) });

describe('which modules a board takes', () => {
  it('the TinyArcBuddy none, the others all but those for the wireless slot of the K-Comp V2', () => {
    expect(SLOT_MODULES).toEqual(expect.arrayContaining(['hc05', 'esp8266']));
    const refused = (boardId: string): string[] => CATALOG.components.filter((def) => getModuleRefusal(BOARDS[boardId], def.id)).map((def) => def.id);
    expect(refused('kcomp-v2')).toEqual([]);
    expect(refused(ESP)).toEqual(SLOT_MODULES);
    expect(refused(BUDDY)).toEqual(CATALOG.components.map((def) => def.id));
  });

  it.each(listBoards().map(({ id }) => id))('%s: the planner refuses what the board does not take, with the same reason', (boardId) => {
    for (const { id } of CATALOG.components) {
      expect(planComponentInstance({ ...emptyDesign(boardId), nextInst: 1 }, id).blockedReason ?? null, id).toBe(getModuleRefusal(BOARDS[boardId], id));
    }
  });

  it('no preset has a module its board does not take', () => {
    for (const board of listBoards()) {
      for (const preset of getBoardPresets(board.id)) {
        expect(preset.external.filter(({ id }) => getModuleRefusal(board, id)), preset.id).toEqual([]);
      }
    }
    expect(listBoards().filter((board) => !boardSupportsExternalModules(board)).map((board) => board.id)).toEqual([BUDDY]);
  });
});

describe('a module the board does not take', () => {
  beforeEach(() => startApp());

  it.each([
    [BUDDY, 'sg90-180', 'toast.externalUnsupported'],
    [ESP, 'hc05', 'toast.slotUnsupported']
  ])('%s: %s is not added, and the user learns why', async (boardId, compId, why) => {
    await startApp(boardId);
    await addComponent(compId);
    expect(modules()).toEqual([]);
    expect(toasts.map(({ msg }) => msg)).toEqual([t(why, { board: BOARDS[boardId].shortName, list: names(compId) })]);
  });

  it('is left out of a file and named, the rest opens', async () => {
    expect(await openProject(fileWith(ESP, 'hc05', 'bmp280', 'no-such-module', 'esp8266', 'sg90-180'))).toEqual({
      loaded: true,
      notes: [
        t('toast.unknownModulesSkipped', { count: 1, list: 'no-such-module' }),
        t('toast.slotUnsupported', { board: BOARDS[ESP].shortName, list: names('hc05', 'esp8266') })
      ]
    });
    expect(modules()).toEqual(['bmp280', 'sg90-180']);
  });

  it('is left out of a file for a board without external modules, two of a kind are named once', async () => {
    await addComponent('bmp280');
    expect(await openProject(fileWith(BUDDY, 'sg90-180', 'sg90-180', 'ds18b20'))).toEqual({
      loaded: true, notes: [t('toast.externalUnsupported', { board: BOARDS[BUDDY].shortName, list: names('sg90-180', 'ds18b20') })]
    });
    expect(modules()).toEqual([]);
    await performUndo();
    expect(modules()).toEqual(['bmp280']);
  });

  it('a file with nothing but modules the board takes has no notes', async () => {
    expect(await openProject(fileWith('kcomp-v2', 'hc05', 'bmp280'))).toEqual({ loaded: true, notes: [] });
    expect(modules()).toEqual(['hc05', 'bmp280']);
  });
});

describe('the message after opening a project (#207)', () => {
  const doc = fileWith(BUDDY, 'sg90-180');
  const leftOut = (): string => t('toast.externalUnsupported', { board: BOARDS[BUDDY].shortName, list: names('sg90-180') });
  const shown = (): string[] => (byId('statusToast').firstChild?.textContent ?? '').split('\n');

  /** Two messages one after the other: nobody could read the first one. */
  const WAYS: ReadonlyArray<readonly [name: string, opened: () => string, open: () => Promise<unknown>]> = [
    ['a file', () => t('toast.loadedFile', { file: 'radar.kcomp.json' }), async () => {
      const input = byId<HTMLInputElement>('projectFileInput');
      Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'radar.kcomp.json', text: async () => JSON.stringify(doc) }] });
      input.dispatchEvent(new Event('change'));
      await until(() => expect(shown()[0]).not.toBe(''));
    }],
    ['a share link', () => t('toast.loadedShare'), async () => {
      window.location.hash = `#cfg=${await encodeDocumentToHashPayload(doc)}`;
      const link: OpenedProject = await openShareLink();
      window.history.replaceState(null, '', window.location.href.split('#')[0]);
      announceStartupProject(link, NOT_OPENED);
    }],
    ['a draft', () => t('toast.restoredAutoSave'), async () => {
      localStorage.setItem('kcomp_autosave_v1', JSON.stringify(doc));
      announceStartupProject(NOT_OPENED, await openDraft());
    }]
  ];

  it.each(WAYS)('%s: says that it is open and what is left out', async (_name, opened, open) => {
    await startApp();
    byId('statusToast').replaceChildren();
    await open();
    expect(shown()).toEqual([opened(), leftOut()]);
    expect(toasts).toEqual([]);
  });
});
