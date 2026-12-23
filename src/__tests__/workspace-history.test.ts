// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #130 Undo, redo, Delete and R belong to the open workspace: real shell, shortcuts, topbar and Shield module in jsdom.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { addComponent, removeComponent } from '../core/hardware';
import { captureSnapshot, pushUndoState, restoreSnapshot } from '../core/persistence';
import { state } from '../core/state';
import { setLocaleAsync, t } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { appBus } from '../store/bus';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { updateHistoryButtons } from '../ui/history';
import { activateWorkspace, initWorkspaceShell, renderActiveWorkspaceStage, type WorkspaceId } from '../workspaces';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { pointer } from './helpers/shield-touch-env';
import { resetArchEnv } from './helpers/test-env';

/** The first switch to Shield imports its chunk. */
const LAZY_LOAD_MS = 10_000;
const byId = <T extends HTMLElement = HTMLButtonElement>(id: string): T => document.getElementById(id) as T;
const quickRotate = vi.fn();
const originalWidth = window.innerWidth;

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(ev);
  return ev;
}
const ctrl = (key: string, shiftKey = false): KeyboardEvent => press(key, { ctrlKey: true, shiftKey });

const testPoints = (): number => state.shield?.parts.filter((p) => p.footprintId === 'TestPoint_1mm').length ?? 0;
const modules = (): string[] => state.active.map((i) => i.compId);
const projectSteps = (): number[] => [state.undoStack.length, state.redoStack.length];

/** With the mouse, as on the desktop: pick the part in the palette, click on the canvas, leave the tool. */
function placeTestPoint(x = 300): void {
  document.querySelector<HTMLElement>('[data-place-fp="TestPoint_1mm"]')!.click();
  const canvas = document.querySelector<HTMLCanvasElement>('.shield-canvas')!;
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) pointer(canvas, type, { x, y: 300 }, 'mouse');
  press('Escape');
}

beforeAll(() => {
  const noop = (): void => {};
  resetArchEnv('kcomp-v2');
  // The document listeners cannot be removed again, so they are bound once; the topbar is new in every test.
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
  document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '');
  bindUIEvents({
    recomputeAndRender: noop, switchBoard: async () => {}, openPrintStopSheet: noop, openProjectCharterLazy: async () => {},
    openSvgLibrary: noop, openAboutModal: noop, openSettingsModal: noop, closeSettingsModal: noop, exportMasterSvg: noop,
    quickRotateComponent: quickRotate, syncCarrierVisuals: noop, renderDockedComponentsAndWires: noop, resetViewFit: noop,
    applyViewBox: noop, setHoveredNet: noop, setHwHover: noop, flashTarget: noop
  } satisfies AppEventDeps);
});
afterAll(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth });
});

let shell: HTMLElement[];
beforeEach(async () => {
  shell ??= Array.from(document.body.children) as HTMLElement[];
  resetArchEnv('kcomp-v2');
  document.body.replaceChildren(...shell);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  for (const [prop, value] of [['clientWidth', 800], ['clientHeight', 600]] as const) {
    Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
  }
  Object.assign(state, { undoStack: [], redoStack: [], shield: null, circuit: null, focusedId: null });
  settingsStore.applyPreset('professional', false);
  appBus.on('history:push', () => pushUndoState());
  appBus.on('history:updateButtons', () => updateHistoryButtons());
  projectStore.subscribe((derived) => renderActiveWorkspaceStage(derived));
  quickRotate.mockClear();
  initWorkspaceShell();
  await addComponent('bmp280');
  await addComponent('joystick-2axis');
  state.focusedId = state.active[1].instanceId;
});
afterEach(async () => {
  await activateWorkspace('hardware');
  for (const prop of ['clientWidth', 'clientHeight']) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[prop];
});

describe('#130 undo and redo act on the open workspace only', () => {
  it('Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z in Shield take one Shield step and none of the project', async () => {
    await activateWorkspace('shield');
    placeTestPoint();
    const before = { modules: modules(), steps: projectSteps(), parts: state.shield!.parts.length };
    expect(testPoints()).toBe(1);
    expect(ctrl('z').defaultPrevented).toBe(true);
    expect(testPoints()).toBe(0);
    expect([modules(), projectSteps()]).toEqual([before.modules, before.steps]);
    ctrl('y');
    expect(state.shield!.parts.length, 'exactly once').toBe(before.parts);
    ctrl('z');
    ctrl('Z', true);
    expect([testPoints(), state.shield!.parts.length]).toEqual([1, before.parts]);
    expect([modules(), projectSteps()]).toEqual([before.modules, before.steps]);
  }, LAZY_LOAD_MS);

  it('↶ ↷ in the topbar do the same, also with two steps', async () => {
    await activateWorkspace('shield');
    placeTestPoint(300);
    placeTestPoint(420);
    const before = [modules(), projectSteps()];
    byId('btnUndo').click();
    expect(testPoints()).toBe(1);
    byId('btnUndo').click();
    expect([testPoints(), byId('btnUndo').disabled, byId('btnRedo').disabled]).toEqual([0, true, false]);
    byId('btnRedo').click();
    byId('btnRedo').click();
    expect([testPoints(), byId('btnUndo').disabled, byId('btnRedo').disabled]).toEqual([2, false, true]);
    expect([modules(), projectSteps()]).toEqual(before);
  }, LAZY_LOAD_MS);

  it('without a Shield step ↶ is locked and says why, and Ctrl+Z leaves the project alone', async () => {
    const undo = byId('btnUndo');
    expect([undo.disabled, undo.title]).toEqual([false, t('topbar.undoTitle')]);
    await activateWorkspace('shield');
    expect(undo.disabled).toBe(true);
    expect(undo.title).toBe(t('topbar.undoInTitle', { name: t('ws.shield'), home: t('ws.hardware') }));
    expect(undo.getAttribute('aria-label')).toBe(undo.title);
    const before = [modules(), projectSteps()];
    ctrl('z');
    ctrl('y');
    expect([modules(), projectSteps()]).toEqual(before);
    await setLocaleAsync('de');
    expect(undo.title).toContain('Projektschritte');
    await setLocaleAsync('en');
    await activateWorkspace('hardware');
    expect([undo.disabled, undo.title]).toEqual([false, t('topbar.undoTitle')]);
  }, LAZY_LOAD_MS);

  it('Hardware, Device and Program keep the history of the project', async () => {
    for (const ws of ['hardware', 'device', 'program'] as const) {
      await activateWorkspace(ws);
      ctrl('z');
      await vi.waitFor(() => expect(modules(), ws).toEqual(['bmp280']));
      byId('btnRedo').click();
      await vi.waitFor(() => expect(modules(), ws).toEqual(['bmp280', 'joystick-2axis']));
    }
  }, LAZY_LOAD_MS);
});

describe('#130 Delete and R need Hardware on the screen', () => {
  for (const ws of ['shield', 'device', 'program'] as WorkspaceId[]) {
    it(`${ws}: the module that is still focused stays as it is`, async () => {
      await activateWorkspace(ws);
      const focused = state.focusedId;
      for (const key of ['Delete', 'Backspace', 'r', 'R']) press(key);
      expect(modules()).toEqual(['bmp280', 'joystick-2axis']);
      expect(quickRotate).not.toHaveBeenCalled();
      expect(state.focusedId).toBe(focused);
    }, LAZY_LOAD_MS);
  }

  it('hardware: R turns it and Delete removes it', () => {
    press('r');
    expect(quickRotate).toHaveBeenCalledWith(state.focusedId, 90);
    press('Delete');
    expect(modules()).toEqual(['bmp280']);
  });

  it('Delete in Shield still removes what is selected there', async () => {
    await activateWorkspace('shield');
    placeTestPoint();
    press('Delete');
    expect(testPoints()).toBe(0);
    expect(modules()).toHaveLength(2);
  }, LAZY_LOAD_MS);
});

describe('#130 Shield steps belong to the document they were made in', () => {
  const board = getBoardById('kcomp-v2')!;
  let store: ShieldSessionStore;
  beforeEach(() => {
    store = new ShieldSessionStore();
    store.hydrateForBoard(board);
  });
  afterEach(() => store.dispose());

  it('a project undo that brings an older Shield back ends them: redo cannot add a part twice', async () => {
    const older = captureSnapshot();
    store.placeNewPart('TestPoint_1mm', 10_000, 10_000);
    const newer = captureSnapshot();
    await restoreSnapshot(older);
    store.hydrateForBoard(board);
    expect([testPoints(), store.commands.canUndo(), store.commands.canRedo()]).toEqual([0, false, false]);
    store.undo();
    await restoreSnapshot(newer);
    store.hydrateForBoard(board);
    store.redo();
    expect(testPoints()).toBe(1);
  });

  it('a project undo of something else keeps them', async () => {
    store.placeNewPart('TestPoint_1mm', 10_000, 10_000);
    const snapshot = captureSnapshot();
    removeComponent(state.active[0].instanceId);
    await restoreSnapshot(snapshot);
    store.hydrateForBoard(board);
    expect(store.commands.canUndo()).toBe(true);
    store.undo();
    expect(testPoints()).toBe(0);
  });
});
