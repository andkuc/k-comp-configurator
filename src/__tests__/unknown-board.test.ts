// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #244: a project for a board this app does not have is not opened, and the message names the board. Before, it opened on the default
// board without its circuit and its Shield, and a draft was overwritten with that a moment later. The draft: project-changes-app.test.ts.
import { beforeEach, expect, it, vi } from 'vitest';
import { encodeDocumentToHashPayload } from '../core/document';
import { t } from '../i18n';
import { addComponent, canUndoProject, openProject, serializeProjectDocument, UnknownBoardError } from '../store/project';
import type { ProjectDocument } from '../types';
import { NOT_OPENED } from '../ui/open-outcome';
import { announceStartupProject } from '../ui/project-actions';
import { openShareLink } from '../ui/share-link';
import { byId, startApp } from './helpers/project-app';
import { projectFile } from './helpers/project-file';
import { until } from './helpers/waiting';

const doc: ProjectDocument = projectFile({ boardId: 'board-x', modules: [{ compId: 'ds18b20', pinMap: { DQ: 'IO4' } }] }, { name: 'Weather' });
const shown = (): string => byId('statusToast').firstChild?.textContent ?? '';
const because = (notOpened: string): string => `${notOpened} ${t('open.unknownBoard', { board: 'board-x' })}`;

beforeEach(async () => {
  await startApp('esp32-s3-devkit');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  byId('statusToast').replaceChildren();
});

it('leaves the open project alone', async () => {
  await addComponent('bmp280');
  const [before, couldUndo] = [serializeProjectDocument(), canUndoProject()];
  await expect(openProject(doc)).rejects.toThrow(UnknownBoardError);
  expect([serializeProjectDocument(), canUndoProject()]).toEqual([before, couldUndo]);
});

it('as a file: the message names file and board', async () => {
  const input = byId<HTMLInputElement>('projectFileInput');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'weather.kcomp.json', text: async () => JSON.stringify(doc) }] });
  input.dispatchEvent(new Event('change'));
  await until(() => expect(shown()).toBe(because(t('open.fileFailed', { file: 'weather.kcomp.json' }))));
});

it('as a share link: the message names the board', async () => {
  window.location.hash = `#cfg=${await encodeDocumentToHashPayload(doc)}`;
  announceStartupProject(await openShareLink(), NOT_OPENED);
  window.history.replaceState(null, '', window.location.href.split('#')[0]);
  expect(shown()).toBe(because(t('open.linkFailed')));
});
