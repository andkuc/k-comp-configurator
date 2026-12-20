// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Vitest fixture: resets board, catalog, stores, workspace shell and a minimal workbench DOM between tests.
import { setActiveBoard } from '../../boards';
import { CATALOG } from '../../catalog';
import { getActiveOnboardDefs, state } from '../../core/state';
import { initI18n } from '../../i18n';
import { projectStore } from '../../store';
import { resetWorkspaceShell } from '../../workspaces';

export function resetArchEnv(boardId = 'esp32-s3-devkit'): void {
  initI18n();
  resetWorkspaceShell();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = board.defaultCodeProfile;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  if (board.capabilities.hasWirelessSlot) state.onboard.onboard_wireless = false;

  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }

  document.body.innerHTML = `
    <nav id="workspaceSwitchSlot"></nav>
    <section id="workspaceStage" class="workspace-stage hidden"></section>
    <main id="workspace" class="workspace"></main>`;
}
