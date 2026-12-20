// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Browser DOM Actions for Project Persistence (Save Dialog / Download, Presets Select & History Buttons)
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

/** Minimal File System Access API surface (Chromium only; not part of TypeScript's DOM lib). */
interface SaveFileHandleLike {
  readonly name: string;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}
type ShowSaveFilePicker = (opts: {
  suggestedName?: string;
  types?: Array<{ description?: string; accept: Record<string, string[]> }>;
}) => Promise<SaveFileHandleLike>;

function downloadBlob(blob: Blob, fname: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Saves the project as `.kcomp.json`: opens the browser's save dialog where available (Chromium), otherwise
 * (Firefox, Safari, sandboxed frames) falls back to a plain download. Cancelling the dialog saves nothing.
 */
export async function saveProjectFile(): Promise<void> {
  const jsonStr = JSON.stringify(buildProjectExportDocument(), null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const suggestedName = getProjectExportFilename();
  const picker = (window as Window & { showSaveFilePicker?: ShowSaveFilePicker }).showSaveFilePicker;
  let savedAs = suggestedName;
  if (typeof picker === 'function') {
    try {
      const handle = await picker.call(window, {
        suggestedName,
        types: [{ description: t('menu.saveFileType'), accept: { 'application/json': ['.json'] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      savedAs = handle.name;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.warn('Save dialog unavailable, falling back to download', err);
      downloadBlob(blob, suggestedName);
    }
  } else {
    downloadBlob(blob, suggestedName);
  }
  appBus.emit('ui:toast', { msg: t('toast.saved', { file: savedAs }), opts: null });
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
