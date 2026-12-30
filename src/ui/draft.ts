// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The draft of Auto-Save in the browser storage: written a moment after every change of the project, read at the start
import { readProject } from '../core/format/project-format';
import { t } from '../i18n/index';
import { appBus } from '../store/bus';
import { isEmptyProject, openProject, serializeProjectDocument } from '../store/project';
import { isAutoSaveEnabled } from './chrome-prefs';
import { NOT_OPENED, describeOpenProblem, type OpenOutcome } from './open-outcome';

const DRAFT_KEY = 'kcomp_autosave_v1';
const WRITE_AFTER_MS = 380;
let timer: ReturnType<typeof setTimeout> | null = null;
/**
 * Whether the draft is one of the project on this page: opened or written here. One that did not open is not, so an empty project does
 * not remove it. It stays until there is something to take its place (#243, #245).
 */
let isOfThisProject = false;

function cancelWrite(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

/** Removes the draft and cancels a write that is due, so that it cannot come back right after (#68). */
export function clearDraft(): void {
  cancelWrite();
  isOfThisProject = false;
  try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
}

export function writeDraft(): void {
  cancelWrite();
  if (!isAutoSaveEnabled()) return;
  try {
    const doc = serializeProjectDocument();
    if (!isEmptyProject(doc)) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(doc));
      isOfThisProject = true;
    } else if (isOfThisProject) clearDraft();
  } catch (_) {}
}

export function writeDraftSoon(): void {
  cancelWrite();
  timer = setTimeout(writeDraft, WRITE_AFTER_MS);
}

/** Without access to the storage nothing was saved there either. */
function readDraft(): string | null {
  try { return localStorage.getItem(DRAFT_KEY); } catch (_) { return null; }
}

/** Opens the draft of the last visit, if there is one worth it. */
export async function openDraft(): Promise<OpenOutcome> {
  const raw = isAutoSaveEnabled() ? readDraft() : null;
  if (!raw) return NOT_OPENED;
  try {
    const doc = readProject(JSON.parse(raw));
    if (isEmptyProject(doc)) return NOT_OPENED;
    const outcome = await openProject(doc, { step: false });
    isOfThisProject = outcome.loaded;
    return outcome.loaded ? outcome : { ...outcome, problem: t('open.draftWaits') };
  } catch (err) {
    console.warn('Invalid auto-save draft ignored:', err);
    return { ...NOT_OPENED, problem: `${describeOpenProblem(err, 'open.draftFailed')} ${t('open.draftStays')}` };
  }
}

/** From now on the draft follows the project, beginning with the one that is open: it may be from a share link. */
export function bindDraft(): void {
  appBus.on('project:changed', writeDraftSoon);
  appBus.on('design:replaced', ({ reason }) => { if (reason === 'new') clearDraft(); });
  writeDraftSoon();
}
