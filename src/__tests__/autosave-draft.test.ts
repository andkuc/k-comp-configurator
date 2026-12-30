// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #129 What the autosave keeps: the project name as it is typed, a circuit without modules, and nothing for an empty design.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import { resetToNewDesign } from '../store/project';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { bindDraft, clearDraft, openDraft, writeDraft } from '../ui/draft';
import { resetArchEnv } from './helpers/test-env';
import { state } from './helpers/project-state';
import { setAutoSaveEnabled } from '../ui/chrome-prefs';

const DRAFT_KEY = 'kcomp_autosave_v1';
const draft = () => JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');

beforeEach(() => {
  resetArchEnv('kcomp-v2');
  bindDraft();
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
  bindUIEvents(new Proxy({}, { get: () => vi.fn() }) as AppEventDeps);
  resetToNewDesign();
  setAutoSaveEnabled(true);
});
afterEach(() => {
  clearDraft();
  resetToNewDesign();
  setAutoSaveEnabled(false);
  vi.useRealTimers();
});

describe('#129 autosave draft', () => {
  it('the project name is saved while typing; without a name the empty design leaves no draft', () => {
    vi.useFakeTimers();
    const input = document.getElementById('projectNameInput') as HTMLInputElement;
    const type = (value: string): void => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    type('Station');
    expect(draft()).toBeNull(); // written once after typing, not per key
    vi.advanceTimersByTime(380);
    expect(draft().name).toBe('Station');
    type('');
    vi.advanceTimersByTime(380);
    expect(draft()).toBeNull();
  });

  it('a design of discrete parts alone is saved and comes back', async () => {
    const circuit = addDiscretePart(createEmptyCircuit(state.boardId), 'resistor', { workbenchPos: { x: 960, y: 120 }, rotation: 0 }).doc;
    state.circuit = circuit;
    writeDraft();
    expect(draft()).not.toBeNull();
    state.circuit = null; // the page reloads
    expect(await openDraft()).toEqual({ loaded: true, notes: [] });
    expect(state.circuit!.parts).toHaveLength(1);
    expect(state.circuit!.parts[0]).toMatchObject({ id: circuit.parts[0].id, workbenchPos: { x: 960, y: 120 } });
  });

  it('a circuit without parts counts as empty, when saving and when loading', async () => {
    state.circuit = createEmptyCircuit(state.boardId);
    state.projectName = 'x';
    writeDraft();
    expect(draft().name).toBe('x');
    state.projectName = '';
    writeDraft();
    expect(draft()).toBeNull();

    state.projectName = 'x';
    writeDraft();
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft(), name: '' }));
    expect(await openDraft()).toEqual({ loaded: false, notes: [] });
  });
});
