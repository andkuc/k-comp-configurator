// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A board chosen in the topbar, and what the page shows of the board
import { getBoardById } from '../boards';
import { t } from '../i18n/index';
import { projectStore } from '../store';
import { hasHardware, switchProjectBoard } from '../store/project';
import { renderWorkspaceSwitcher } from '../workspaces';
import { mountBoardArt } from './design-art';
import { renderCategoryTabs } from './inspector';
import { populatePresets } from './project-actions';
import { syncBoardHeaderUI } from './topbar-chrome';

/** Asks first when modules, circuit or Shield would be gone; undo brings them back all the same. */
export async function chooseBoard(boardId: string): Promise<void> {
  const target = getBoardById(boardId);
  if (!target) return;
  const isOther = target.id !== projectStore.getDerived().board.id;
  const mayGo = !isOther || !hasHardware() || window.confirm(t('board.switchConfirm', { board: target.name }));
  const isThere = mayGo && await switchProjectBoard(target.id);
  if (!isThere) syncBoardHeaderUI(); // the list goes back to the board of the project
}

/** Everything around the canvas that depends on the board. The drawing of the project follows right after (`board:changed`). */
export function showBoardOfProject(): void {
  mountBoardArt(projectStore.getDerived().board);
  syncBoardHeaderUI();
  renderWorkspaceSwitcher();
  populatePresets();
  renderCategoryTabs();
}
