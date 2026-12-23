// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Browser DOM Actions for Project Persistence (Save Dialog / Download, Share Link, Start-Up Toast, Presets & History Buttons)
import { getActiveBoard } from '../boards';
import {
  buildProjectExportDocument,
  buildShareLink,
  getPresetsForBoard,
  getProjectExportFilename,
  resetToNewDesign,
  type ShareLinkOutcome
} from '../core/persistence';
import { state } from '../core/state';
import { t, tPreset } from '../i18n/index';
import { hasCapability } from '../services';
import { appBus, type ToastOptions } from '../store/bus';
import { $, showToast } from './dom-utils';
import { hasFinePointer, onViewportChange } from './layout/viewport';

const isAbort = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError';
const toast = (msg: string, opts: ToastOptions | null = null): void => { appBus.emit('ui:toast', { msg, opts }); };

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
 * (Firefox, Safari, sandboxed frames) falls back to a plain download. Cancelling the dialog saves nothing. Without a
 * mouse or pen it offers the download then: phone pickers may be unable to create a new file (#93, MF-27).
 */
export async function saveProjectFile(): Promise<void> {
  const jsonStr = JSON.stringify(buildProjectExportDocument(), null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const suggestedName = getProjectExportFilename();
  const saveAsDownload = (): void => {
    downloadBlob(blob, suggestedName);
    toast(t('toast.saved', { file: suggestedName }));
  };
  if (!hasCapability('saveFilePicker')) {
    saveAsDownload();
    return;
  }
  try {
    const handle = await (window as unknown as { showSaveFilePicker: ShowSaveFilePicker }).showSaveFilePicker({
      suggestedName,
      types: [{ description: t('menu.saveFileType'), accept: { 'application/json': ['.json'] } }]
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    toast(t('toast.saved', { file: handle.name }));
  } catch (err) {
    if (!isAbort(err)) {
      console.warn('Save dialog unavailable, falling back to download', err);
      saveAsDownload();
    } else if (!hasFinePointer()) {
      toast(t('toast.saveCancelled'), { actionLabel: t('toast.saveDownloadBtn'), duration: 8000, onAction: saveAsDownload });
    }
  }
}

/** The share sheet is for touch devices; with a mouse or pen "copy link" stays what it was (concept §8.8). */
const usesShareSheet = (): boolean => hasCapability('share') && !hasFinePointer();

/** `failed`: the share sheet did not open, use another way. */
async function openShareSheet(url: string): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ title: document.title, url });
    return 'shared';
  } catch (err) {
    if (isAbort(err)) return 'cancelled';
    console.warn('Share sheet unavailable, falling back to the clipboard', err);
    return 'failed';
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (!hasCapability('clipboardWrite')) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.warn('Clipboard unavailable, showing the link instead', err);
    return false;
  }
}

/** Shares the project link: share sheet (touch only), else clipboard, else a prompt to copy it by hand. */
export async function shareProjectLink(): Promise<void> {
  try {
    const { url, strippedShieldRouting } = await buildShareLink();
    const sheet = usesShareSheet() ? await openShareSheet(url) : 'failed';
    if (sheet !== 'failed') {
      if (sheet === 'shared' && strippedShieldRouting) toast(t('shield.shareSheetStrippedRouting'));
    } else if (await copyToClipboard(url)) {
      toast(strippedShieldRouting ? t('shield.shareStrippedRouting') : t('toast.shareCopied'));
    } else {
      window.prompt(t('toast.sharePrompt'), url);
    }
  } catch (err) {
    console.error(err);
    toast(t('toast.shareError'));
  }
}

/** Names the two share buttons after what they do here: open the share sheet or copy the link. */
export function bindShareLabels(): void {
  const label = (sel: string, key: string, titleKey?: string): void => {
    const el = $(sel) as HTMLElement | null;
    if (!el) return;
    el.dataset.i18n = key;
    el.textContent = t(key);
    if (!titleKey) return;
    el.dataset.i18nTitle = titleKey;
    el.title = t(titleKey);
  };
  const sync = (): void => {
    const sheet = usesShareSheet();
    label('#btnShareLink .pm-label', sheet ? 'menu.shareSheet' : 'menu.share');
    label('#btnPrintShareLink', sheet ? 'charter.btnShareLink' : 'charter.btnCopyLink', sheet ? 'menu.shareSheet' : 'charter.btnCopyLinkTitle');
  };
  sync();
  onViewportChange('finePointer', sync);
}

/**
 * The one toast after start-up. There is a single toast element, so the reason why a share link failed and the note
 * about the auto-save that was restored instead share it (#93, MF-28).
 */
export function announceStartupProject(shareLink: ShareLinkOutcome, restoredAutoSave: boolean): void {
  const parts: string[] = [];
  if (shareLink === 'damaged') parts.push(t('toast.shareLinkDamaged'));
  if (shareLink === 'unsupported') parts.push(t('toast.shareLinkUnsupported'));
  const failed = parts.length > 0;
  if (restoredAutoSave) parts.push(t('toast.restoredAutoSave'));
  if (!parts.length) return;
  showToast(parts.join(' '), {
    duration: failed ? 10000 : 5000,
    ...(restoredAutoSave ? { actionLabel: t('toast.newDesignBtn'), onAction: () => resetToNewDesign() } : {})
  });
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
