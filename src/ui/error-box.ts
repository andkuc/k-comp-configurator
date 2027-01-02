// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The box for everything nobody expected (#213): errors and rejected promises no code took care of, and a start that failed. It says
// what happened and what to do, stands at the edge and stops no work. Errors with an answer of their own never get here.
import { isNoFault, readError, writeErrorReport, type CountedError } from '../core/error-report';
import { html, type Html } from '../core/html';
import { getLocale, onLocaleChange, t } from '../i18n/index';
import { getBrowserName } from '../services/capabilities';
import { isEmptyProject, serializeProjectDocument } from '../store/project';
import type { ProjectDocument } from '../types';
import { getActiveWorkspace } from '../workspaces';
import { copyOrSay } from './clipboard';
import { $, showToast } from './dom-utils';
import { hasDraft, isDraftSafe } from './draft';
import { getVisibleArea } from './layout/viewport';
import { setHtml } from './markup';
import { saveProjectFile } from './project-actions';

/** `part`: a piece of the app that loads later did not. `start`: the app did not get through its start. */
type Problem = 'fault' | 'part' | 'start';

const TEXTS: Readonly<Record<Problem, { title: string; body: string }>> = {
  fault: { title: 'error.title', body: 'error.body' },
  part: { title: 'error.partTitle', body: 'error.partBody' },
  start: { title: 'error.startTitle', body: 'error.startBody' }
};
/** More than these do not help anybody, and a fault in a timer never ends. */
const MAX_ERRORS = 5;

/** What went wrong since the start, each once. */
const errors = new Map<string, CountedError>();
/** Errors of parts that did not load. Most of them have an answer where the part is used, and never come to the window. */
const partErrors = new WeakSet<object>();
let shown: Problem | null = null;

/** Counts an error. `false` when it is an old one. */
function note(thrown: unknown): boolean {
  const facts = readError(thrown, window.location.origin);
  const key = [facts.title, facts.places[0]].join('\n');
  const times = errors.get(key)?.times ?? 0;
  if (times || errors.size < MAX_ERRORS) errors.set(key, { ...facts, times: times + 1 });
  return times === 0;
}

/** `null` when the fault is in the project itself. */
function readOpenProject(): ProjectDocument | null {
  try {
    return serializeProjectDocument();
  } catch (err) {
    note(err);
    return null;
  }
}

function writeReport(): string {
  const { width, top, bottom } = getVisibleArea();
  return writeErrorReport({
    time: new Date().toISOString(), browser: getBrowserName(), window: `${Math.round(width)} x ${Math.round(bottom - top)}`,
    language: getLocale(), board: readOpenProject()?.nodes[0]?.boardId ?? 'unknown', workspace: getActiveWorkspace()
  }, [...errors.values()]);
}

function renderBox(problem: Problem): Html {
  const open = readOpenProject();
  const canSave = open !== null && !isEmptyProject(open);
  // It only promises what is true: Auto-Save is off at first, and the storage may be full
  const isSafe = problem === 'start' ? hasDraft() : canSave && isDraftSafe();
  const project = isSafe ? t('error.draftSafe') : canSave ? t('error.saveFirst') : '';
  return html`
    <div class="error-box-head">
      <strong id="errorBoxTitle">${t(TEXTS[problem].title)}</strong>
      <button type="button" id="btnErrorClose" class="btn btn-ghost btn-xs" aria-label="${t('modal.close')}" title="${t('modal.close')}">✕</button>
    </div>
    <p>${t(TEXTS[problem].body)}${project ? ` ${project}` : ''}</p>
    <div class="error-box-actions">
      ${canSave ? html`<button type="button" id="btnErrorSave" class="btn btn-primary btn-sm">${t('menu.save')}</button>` : ''}
      ${problem === 'start' && hasDraft() ? html`<button type="button" id="btnErrorNoDraft" class="btn btn-ghost btn-sm">${t('error.withoutDraft')}</button>` : ''}
      <button type="button" id="btnErrorCopy" class="btn btn-ghost btn-sm">${t('error.copyDetails')}</button>
    </div>
    <details id="errorDetails"><summary>${t('error.details')}</summary><pre></pre></details>`;
}

function showReport(): void {
  const report = $('#errorDetails pre') as HTMLElement | null;
  if (report) report.textContent = writeReport();
}

function close(): void {
  shown = null;
  const box = $('#errorBox') as HTMLElement | null;
  box?.classList.add('hidden');
  box?.replaceChildren();
}

async function copyReport(): Promise<void> {
  if (await copyOrSay(writeReport())) showToast(t('api.toastCopied', { item: t('error.report') }));
  else ($('#errorDetails') as HTMLDetailsElement | null)?.setAttribute('open', ''); // to copy it by hand
}

function saveProject(): void {
  saveProjectFile().catch((err: unknown) => {
    note(err);
    showReport();
    showToast(t('error.saveFailed'));
  });
}

/** The same page with the draft left alone: it stays stored, in case it is what the app cannot draw. */
function startWithoutDraft(): void {
  window.location.assign(`${window.location.pathname}?autosave=0`);
}

function show(problem: Problem): void {
  const box = $('#errorBox') as HTMLElement | null;
  if (!box) return;
  shown = problem;
  setHtml(box, renderBox(problem));
  box.classList.remove('hidden');
  showReport();
  const bind = (id: string, run: () => unknown): void => { $(id)?.addEventListener('click', () => { void run(); }); };
  bind('#btnErrorClose', close);
  bind('#btnErrorSave', saveProject);
  bind('#btnErrorNoDraft', startWithoutDraft);
  bind('#btnErrorCopy', copyReport);
}

/**
 * One box, however many errors there are. A fault that was closed stays away when it comes again. A part that does not load is told
 * each time: somebody has clicked for it, and nothing else happens.
 */
function tell(problem: Problem, thrown: unknown): void {
  const isNew = note(thrown);
  if (shown === problem || shown === 'start') showReport();
  else if (isNew || problem === 'part') show(problem);
}

/** The app did not get through its start. */
export const tellFailedStart = (err: unknown): void => tell('start', err);

/** Before anything else runs. Returns the way to end it, which also forgets what was told. */
export function watchForErrors(): () => void {
  const watching = new AbortController();
  const { signal } = watching;
  window.addEventListener('vite:preloadError', (e) => {
    const { payload } = e as Event & { payload?: unknown };
    if (typeof payload === 'object' && payload) partErrors.add(payload);
  }, { signal });
  window.addEventListener('error', ({ error, message, filename }) => {
    if (!isNoFault(error, { message, file: filename })) tell('fault', error ?? message);
  }, { signal });
  window.addEventListener('unhandledrejection', ({ reason }) => {
    if (!isNoFault(reason)) tell(typeof reason === 'object' && reason && partErrors.has(reason) ? 'part' : 'fault', reason);
  }, { signal });
  const stopFollowing = onLocaleChange(() => { if (shown) show(shown); });
  return () => {
    watching.abort();
    stopFollowing();
    errors.clear();
    close();
  };
}
