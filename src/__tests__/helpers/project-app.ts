// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The real page in jsdom for tests of project changes: index.html, the event wiring of the app and its topbar. Pictures come
// from a `fetch` that can be slow or fail.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import { followProject, recomputeAndRender, wireApp } from '../../app-wiring';
import { listBoards } from '../../boards';
import { appBus, projectStore, settingsStore } from '../../store';
import { bindUIEvents, type AppEventDeps } from '../../ui/app-events';
import { showBoardOfProject } from '../../ui/board-switcher';
import { bindCodeBlocksEvents } from '../../ui/code-blocks-panel';
import { forgetBoardArt, loadBoardArt } from '../../ui/design-art';
import { clearDraft } from '../../ui/draft';
import { bindViewportAndDragEvents, quickRotateComponent } from '../../ui/workbench';
import { initWorkspaceShell } from '../../workspaces';
import { state } from './project-state';
import { resetArchEnv } from './test-env';

const DRAFT_KEY = 'kcomp_autosave_v1';
export const DRAFT_MS = 380;
const MODULE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

/** How the pictures arrive: after a while, or not at all (part of the address). */
export const art = { delayMs: 0, missing: [] as string[] };
export const toasts: Array<{ msg: string; onAction?: () => void }> = [];

const boardSvg = (boardId: string): string => readFileSync(resolve(process.cwd(), `src/boards/${boardId}/board.svg`), 'utf-8');
export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function fetchPicture(input: unknown): Promise<Response> {
  const url = String(input);
  if (art.delayMs) await wait(art.delayMs);
  if (art.missing.some((part) => url.includes(part))) return { ok: false, status: 404 } as Response;
  const board = listBoards().find((b) => url.includes(`/${b.id}/`));
  return { ok: true, status: 200, text: async () => (board ? boardSvg(board.id) : MODULE_SVG) } as Response;
}

let shell: Element[] | null = null;

/** The listeners of the page cannot be removed again, so they are bound once per file. */
function bindPageOnce(): Element[] {
  if (shell) return shell;
  vi.stubGlobal('fetch', fetchPicture);
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
  const deps: Partial<AppEventDeps> = { recomputeAndRender, quickRotateComponent };
  bindUIEvents(new Proxy(deps, { get: (own, key) => Reflect.get(own, key) ?? (() => {}) }) as AppEventDeps);
  bindCodeBlocksEvents();
  bindViewportAndDragEvents();
  shell = [...document.body.children];
  return shell;
}

/** A fresh page with an empty project on `boardId`: no steps, no draft, all module pictures at hand. */
export async function startApp(boardId = 'kcomp-v2'): Promise<void> {
  const page = bindPageOnce();
  Object.assign(art, { delayMs: 0, missing: [] });
  localStorage.clear();
  resetArchEnv(boardId);
  document.body.replaceChildren(...page);
  Object.assign(state, {
    shield: null, circuit: null, focusedId: null, editingBlockId: null, projectName: '', onboardVariants: {},
    wireMode: 'smart', snapToGrid: true, codeHints: true, powerRailMode: 'smart', autoSaveEnabled: true
  });
  settingsStore.applyPreset('professional', false);
  wireApp();
  toasts.length = 0;
  appBus.on('ui:toast', ({ msg, opts }) => { toasts.push({ msg, onAction: opts?.onAction }); });
  forgetBoardArt();
  await loadBoardArt(boardId);
  showBoardOfProject();
  initWorkspaceShell();
  followProject();
  projectStore.recompute();
  clearDraft();
  localStorage.clear();
}

export const byId = <T extends HTMLElement = HTMLButtonElement>(id: string): T => document.getElementById(id) as T;

/** Types into a field the way the browser reports it. */
export function type(field: HTMLInputElement | HTMLSelectElement, value: string): void {
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

export const readDraft = (): unknown => JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
