// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Undo / Redo of the Open Workspace (#130): Ctrl+Z, Ctrl+Y and ↶ ↷ in the topbar take the same way. A workspace with a
// history of its own (Shield) gets the step and nobody else; everywhere else it is a step of the project.
import { canRedoProject, canUndoProject, performRedo, performUndo } from '../core/persistence';
import { t } from '../i18n/index';
import { getActiveWorkspace, getActiveWorkspaceHistory, getWorkspaceDescriptor, type WorkspaceHistory } from '../workspaces';
import { $ } from './dom-utils';

const projectHistory: WorkspaceHistory = {
  canUndo: canUndoProject,
  canRedo: canRedoProject,
  undo: () => { void performUndo(); },
  redo: () => { void performRedo(); }
};

const openHistory = (): WorkspaceHistory => getActiveWorkspaceHistory() ?? projectHistory;

export function undoStep(): void {
  openHistory().undo();
}

export function redoStep(): void {
  openHistory().redo();
}

/** Locks ↶ ↷ without a step. In a workspace with its own history they also say whose steps they take back. */
export function updateHistoryButtons(): void {
  const own = getActiveWorkspaceHistory();
  const history = own ?? projectHistory;
  const names = own && {
    name: t(getWorkspaceDescriptor(getActiveWorkspace())!.labelKey),
    home: t(getWorkspaceDescriptor('hardware')!.labelKey)
  };
  const sync = (id: string, enabled: boolean, title: string): void => {
    const btn = $(id) as HTMLButtonElement | null;
    if (!btn) return;
    btn.disabled = !enabled;
    btn.title = title;
    btn.setAttribute('aria-label', title);
  };
  sync('#btnUndo', history.canUndo(), names ? t('topbar.undoInTitle', names) : t('topbar.undoTitle'));
  sync('#btnRedo', history.canRedo(), names ? t('topbar.redoInTitle', names) : t('topbar.redoTitle'));
}
