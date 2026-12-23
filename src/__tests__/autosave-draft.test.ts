// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #129 What the autosave keeps: the project name as it is typed, a circuit without modules, and nothing for an empty design.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import { clearAutoSaveDraft, resetToNewDesign, scheduleAutoSave, tryLoadFromAutoSave } from '../core/persistence';
import { state } from '../core/state';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { resetArchEnv } from './helpers/test-env';

const DRAFT_KEY = 'kcomp_autosave_v1';
const draft = () => JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');

beforeEach(() => {
  resetArchEnv('kcomp-v2');
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
  bindUIEvents(new Proxy({}, { get: () => vi.fn() }) as AppEventDeps);
  resetToNewDesign({ skipUndo: true, silent: true });
  Object.assign(state, { bootComplete: true, autoSaveEnabled: true });
});
afterEach(() => {
  clearAutoSaveDraft();
  resetToNewDesign({ skipUndo: true, silent: true });
  Object.assign(state, { bootComplete: false, autoSaveEnabled: false });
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
    scheduleAutoSave(true);
    expect(draft()).not.toBeNull();
    state.circuit = null; // the page reloads
    expect(await tryLoadFromAutoSave()).toBe(true);
    expect(state.circuit!.parts).toHaveLength(1);
    expect(state.circuit!.parts[0]).toMatchObject({ id: circuit.parts[0].id, workbenchPos: { x: 960, y: 120 } });
  });

  it('a circuit without parts counts as empty, when saving and when loading', async () => {
    state.circuit = createEmptyCircuit(state.boardId);
    localStorage.setItem(DRAFT_KEY, '{}');
    scheduleAutoSave(true);
    expect(draft()).toBeNull();

    state.projectName = 'x';
    scheduleAutoSave(true);
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft(), name: '' }));
    expect(await tryLoadFromAutoSave()).toBe(false);
  });
});
