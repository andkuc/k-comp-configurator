// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The draft of Auto-Save in the browser storage: written a moment after every change of the project, read at the start
import { readProject } from '../core/format/project-format';
import { t } from '../i18n/index';
import { readStored, removeStored, writeStored } from '../platform/browser';
import { READING_MS, appBus } from '../store/bus';
import { isEmptyProject, openProject, serializeProjectDocument } from '../store/project';
import { isAutoSaveEnabled, setAutoSaveEnabled } from './chrome-prefs';
import { showToast } from './dom-utils';
import { NOT_OPENED, describeOpenProblem, type OpenOutcome } from './open-outcome';
import { saveProjectFile } from './project-actions';

const DRAFT_KEY = 'kcomp_autosave_v1';
const WRITE_AFTER_MS = 380;
let timer: ReturnType<typeof setTimeout> | null = null;
/**
 * Whether the draft is one of the project on this page: opened or written here. One that did not open is not, so an empty project does
 * not remove it. It stays until there is something to take its place (#243, #245).
 */
let isOfThisProject = false;
/** The user knows that the browser does not keep the draft. Once is enough: every change would say it again. */
let isLossTold = false;

function cancelWrite(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

/** Removes the draft and cancels a write that is due, so that it cannot come back right after (#68). */
export function clearDraft(): void {
  cancelWrite();
  isOfThisProject = false;
  removeStored(DRAFT_KEY);
}

/** The storage of the browser is full or switched off (#213). The draft before stays there, if there was one. */
function tellLoss(): void {
  if (isLossTold) return;
  isLossTold = true;
  showToast(t('toast.draftNotStored'), { duration: READING_MS, actionLabel: t('menu.save'), onAction: () => { void saveProjectFile(); } });
}

export function writeDraft(): void {
  cancelWrite();
  if (!isAutoSaveEnabled()) return;
  const doc = serializeProjectDocument();
  if (isEmptyProject(doc)) {
    if (isOfThisProject) clearDraft();
  } else if (writeStored(DRAFT_KEY, JSON.stringify(doc))) {
    isOfThisProject = true;
    isLossTold = false;
  } else tellLoss();
}

/** Says what came of it: switched on is not enough when the browser keeps nothing. */
export function switchAutoSave(next: boolean): void {
  isLossTold = false;
  const isKept = setAutoSaveEnabled(next);
  if (!next) clearDraft();
  else if (isKept) writeDraft();
  else tellLoss();
  if (!isLossTold) showToast(t(next ? 'toast.autoSaveEnabled' : 'toast.autoSaveDisabled'));
}

/** Whether the browser has the project as it is now. What was due in a moment is written at once. */
export function isDraftSafe(): boolean {
  if (timer !== null) writeDraft();
  return isOfThisProject && !isLossTold;
}

/** Whether there is a draft at all, of this project or of the last visit. */
export const hasDraft = (): boolean => readStored(DRAFT_KEY) !== null;

export function writeDraftSoon(): void {
  cancelWrite();
  timer = setTimeout(writeDraft, WRITE_AFTER_MS);
}

/** Opens the draft of the last visit, if there is one worth it. */
export async function openDraft(): Promise<OpenOutcome> {
  const raw = isAutoSaveEnabled() ? readStored(DRAFT_KEY) : null;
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
