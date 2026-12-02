// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Board Profile Switching Orchestrator (SVG Asset Load, State Reset & Workspace Sync)
import { getActiveBoard, getBoardById, setActiveBoard, setActiveCarrierEnabled } from '../boards';
import { normalizeCodeProfile } from '../core/code-profiles';
import { resolveAssetUrl } from '../core/constants';
import { pushUndoState } from '../core/persistence';
import { getActiveOnboardDefs, state } from '../core/state';
import { t } from '../i18n/index';
import { renderActiveWorkspaceStage, renderWorkspaceSwitcher } from '../workspaces';
import { showToast } from './dom-utils';
import { populatePresets } from './project-actions';
import { syncBoardHeaderUI } from './topbar-chrome';

export interface BoardSwitchOptions {
  force?: boolean;
  skipUndo?: boolean;
  preserveState?: boolean;
  silent?: boolean;
  codeProfile?: string;
  carrierEnabled?: boolean;
}

export interface BoardSwitchDeps {
  mountBoardSvg: (svgText: string) => void;
  zoomToBoard: () => void;
  resetViewFit: () => void;
  recomputeAndRender: () => void;
}

export async function switchBoard(
  targetBoardId: string,
  deps: BoardSwitchDeps,
  opts: BoardSwitchOptions = {}
): Promise<void> {
  const target = getBoardById(targetBoardId);
  if (!target) return;
  const current = getActiveBoard();
  if (target.id === current.id && state.boardSvgEl) {
    syncBoardHeaderUI();
    return;
  }

  if (!opts.force && state.active.length > 0) {
    const ok = window.confirm(t('board.switchConfirm', { board: target.name }));
    if (!ok) {
      syncBoardHeaderUI();
      return;
    }
  }

  if (!opts.skipUndo && state.bootComplete) pushUndoState();

  const boardRes = await fetch(resolveAssetUrl(target.svgAsset));
  if (!boardRes.ok) throw new Error('Board SVG load failed');
  const svgText = await boardRes.text();

  setActiveBoard(target.id);
  state.boardId = target.id;
  state.codeProfile = normalizeCodeProfile(opts.codeProfile, target);
  state.carrierEnabled =
    typeof opts.carrierEnabled === 'boolean' ? opts.carrierEnabled : Boolean(target.carrier?.defaultEnabled);
  setActiveCarrierEnabled(state.carrierEnabled);

  if (!opts.preserveState) {
    state.active = [];
    state.placedEntries = [];
    state.breadboardRails = [];
    state.focusedId = null;
    state.onboard = {};
    for (const ob of getActiveOnboardDefs()) {
      state.onboard[ob.id] = false;
    }
    if (target.capabilities.hasWirelessSlot) {
      state.onboard.onboard_wireless = false;
    }
    state.oledPaged = false;
  }

  deps.mountBoardSvg(svgText);
  syncBoardHeaderUI();
  renderWorkspaceSwitcher();
  renderActiveWorkspaceStage();
  populatePresets();

  if (!opts.preserveState) {
    if (window.innerWidth <= 960) deps.zoomToBoard();
    else deps.resetViewFit();
    deps.recomputeAndRender();
    if (state.bootComplete && !opts.silent) {
      showToast(t('toast.boardSwitched', { board: target.name }));
    }
  }
}
