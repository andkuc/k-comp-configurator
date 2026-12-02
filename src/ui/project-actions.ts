// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Browser DOM Actions for Project Persistence (File Download, Presets Select & History Buttons)
import { getActiveBoard } from '../boards';
import {
  buildProjectExportDocument,
  getPresetsForBoard,
  getProjectExportFilename
} from '../core/persistence';
import { state } from '../core/state';
import { t, tPreset } from '../i18n/index';
import { appBus } from '../store/bus';
import { $ } from './dom-utils';

export function updateHistoryButtons(): void {
  const u = $('#btnUndo') as HTMLButtonElement | null;
  const r = $('#btnRedo') as HTMLButtonElement | null;
  if (u) u.disabled = state.undoStack.length === 0;
  if (r) r.disabled = state.redoStack.length === 0;
}

export function saveProjectFile(): void {
  const doc = buildProjectExportDocument();
  const jsonStr = JSON.stringify(doc, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const fname = getProjectExportFilename();
  a.download = fname;
  a.click();
  URL.revokeObjectURL(url);
  appBus.emit('ui:toast', { msg: t('toast.saved', { file: fname }), opts: null });
}

export function populatePresets(): void {
  const sel = $('#presetSelect') as HTMLSelectElement | null;
  if (!sel || !state.catalog) return;
  const presets = getPresetsForBoard(getActiveBoard().id);
  sel.innerHTML = `<option value="">${t('topbar.loadPreset')}</option>`;
  for (const p of presets) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = tPreset(p, 'name');
    sel.appendChild(opt);
  }
}
