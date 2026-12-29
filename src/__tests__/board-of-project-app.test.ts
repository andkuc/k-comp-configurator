// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C3b: the board comes from the project only. Whatever the page shows of a board is the same, no matter which board was
// there before and how the project got its board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listBoards } from '../boards';
import { appBus } from '../store/bus';
import { openProject, performRedo, performUndo, serializeProjectDocument, switchProjectBoard } from '../store/project';
import { state } from '../store/state';
import { chooseBoard } from '../ui/board-switcher';
import { startApp } from './helpers/project-app';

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
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll('#btnUndo, #btnRedo, #statusToast, #boardTooltip').forEach((el) => el.remove());
  const canvas = body.querySelector('#masterSvg')!;
  canvas.setAttribute('viewBox', canvas.getAttribute('viewBox')!.split(' ').map(Number).join(' '));
  return { tabs: names, html: body.innerHTML.split(/(?<=>)\s*(?=<)/), tips: tips() };
}

const ids = listBoards().map((b) => b.id);
const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to]));

describe('the page shows the board of the project', () => {
  beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each(pairs)('%s, then %s: chosen, undone, redone, and from a file', async (from, to) => {
    await startApp(to);
    const other = page();
    const file = serializeProjectDocument();
    await startApp(from);
    const first = page();
    expect(first.tips.length).toBeGreaterThan(0);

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
