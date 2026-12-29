// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C3b: the board comes from the project only. Whatever the page shows of a board is the same, no matter which board was
// there before and how the project got its board.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardPresets, listBoards } from '../boards';
import { getSupportedProfiles } from '../core/code-profiles';
import { t, tPreset } from '../i18n';
import { appBus } from '../store/bus';
import { openProject, performRedo, performUndo, serializeProjectDocument, switchProjectBoard } from '../store/project';
import { state } from '../store/state';
import type { ProjectDocument } from '../types';
import { chooseBoard } from '../ui/board-switcher';
import { byId, startApp } from './helpers/project-app';

/** What a pointer over the parts of the board says. */
function tips(): string[] {
  const seen: string[] = [];
  const off = appBus.on('tooltip:showCustom', ({ html }) => { seen.push(String(html)); });
  for (const el of document.querySelectorAll('.ob-pcb-hit, .board-anchor-hit, .kcomp-pin-hit')) {
    el.dispatchEvent(new MouseEvent('pointerenter'));
    el.dispatchEvent(new MouseEvent('pointerleave'));
  }
  off();
  return seen;
}

interface Page { tabs: string[]; html: string[]; tips: string[] }

/** The page without what is about the way here: undo, redo, the last message, the last tooltip and the chosen catalog tab. */
function page(): Page {
  const tabs = [...document.querySelectorAll<HTMLElement>('#categoryTabs .cat-btn')];
  const names = tabs.map((tab) => tab.dataset.cat!);
  tabs[0].click();
  const canvas = document.querySelector('#masterSvg')!;
  canvas.setAttribute('viewBox', canvas.getAttribute('viewBox')!.split(' ').map(Number).join(' '));
  // Left out of the text: a copy of the whole page to remove them from takes eight times as long
  const aboutTheWay = [...document.querySelectorAll('#btnUndo, #btnRedo, #statusToast, #boardTooltip')];
  const html = aboutTheWay.reduce((text, el) => text.replace(el.outerHTML, ''), document.body.innerHTML);
  return { tabs: names, html: html.split(/(?<=>)\s*(?=<)/), tips: tips() };
}

const ids = listBoards().map((b) => b.id);
const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to]));

describe('the page shows the board of the project', () => {
  /** The app right after its start with each board: its page, and its empty project as a file. */
  const started: Record<string, { readonly page: Page; readonly file: ProjectDocument }> = {};
  beforeAll(async () => {
    for (const id of ids) {
      await startApp(id);
      started[id] = { page: page(), file: serializeProjectDocument() };
    }
  });
  beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
  afterEach(() => { vi.restoreAllMocks(); });

  // Two pages that are wrong in the same way are equal, too
  it.each(listBoards().map((board) => [board.id, board] as const))('%s: names, presets and code profiles are those of the board', async (id, board) => {
    await startApp(id);
    const choices = (list: string): string[][] => [...byId<HTMLSelectElement>(list).options].map(({ value, text }) => [value, text]);
    expect([byId('brandBadge').textContent, byId('brandBoardTitle').textContent]).toEqual([board.badge, board.shortName]);
    expect([byId<HTMLSelectElement>('boardSelect').value, choices('boardSelect')]).toEqual([id, listBoards().map((b) => [b.id, b.shortName])]);
    expect(choices('presetSelect')).toEqual([['', t('topbar.loadPreset')], ...getBoardPresets(id).map((p) => [p.id, tPreset(p)])]);
    expect(byId<HTMLSelectElement>('codeProfileSelect').value).toBe(board.defaultCodeProfile);
    expect(choices('codeProfileSelect')).toEqual(getSupportedProfiles(board).map((p) => [p.id, t(p.labelKey)]));
  });

  it.each(pairs)('%s, then %s: chosen, undone, redone, and from a file', async (from, to) => {
    const { page: first } = started[from];
    const { page: other, file } = started[to];
    expect(first.tips.length).toBeGreaterThan(0);
    await startApp(from);

    await chooseBoard(to);
    expect(state.boardId).toBe(to);
    expect(page()).toEqual(other);
    await performUndo();
    expect(page()).toEqual(first);
    await performRedo();
    expect(page()).toEqual(other);
    await switchProjectBoard(from);
    expect(page()).toEqual(first);
    await openProject(file, { step: true });
    expect(page()).toEqual(other);
  });
});
