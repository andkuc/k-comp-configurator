// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #130 Undo, redo, Delete and R belong to the open workspace, #132 another design starts with an empty Shield and no steps,
// #133 no shortcut changes what lies behind an open dialog, #134 Ctrl+S saves from a text field too, with what was just typed:
// real shell, shortcuts, topbar and Shield module in jsdom.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { addDiscretePart, createEmptyCircuit } from '../core/circuit';
import { addCodeBlock } from '../core/code-blocks';
import { addComponent, removeComponent } from '../core/hardware';
import {
  applyProjectDocument, captureSnapshot, loadPreset, pushUndoState, resetToNewDesign, restoreSnapshot
} from '../core/persistence';
import { createEmptyProposal, hasProposalContent } from '../core/proposal';
import { isGroupSelectionEmpty } from '../core/shield';
import { state } from '../core/state';
import { setLocaleAsync, t } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { appBus } from '../store/bus';
import type { ProjectDocument } from '../types';
import { bindUIEvents, type AppEventDeps } from '../ui/app-events';
import { openProjectCharter } from '../ui/charter';
import { updateHistoryButtons } from '../ui/history';
import { closeDialog, isLayerOpen, openDialog } from '../ui/layout/dialog';
import { closeSheet, openSheet } from '../ui/layout/sheet';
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

describe('#133 shortcuts leave the page behind an open dialog alone', () => {
  const HISTORY_KEYS: KeyboardEventInit[] = [{ key: 'z' }, { key: 'y' }, { key: 'Z', shiftKey: true }];
  const about = (): HTMLElement => byId<HTMLElement>('aboutModal');
  const openAbout = (): void => openDialog(about(), byId<HTMLElement>('aboutModalBody'));
  /** On the focused element, as the browser does it. */
  function type(init: KeyboardEventInit): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    (document.activeElement ?? document.body).dispatchEvent(ev);
    return ev;
  }
  /** Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z: no step, and none for the browser either. */
  function pressHistoryKeys(): void {
    for (const init of HISTORY_KEYS) expect(type({ ...init, ctrlKey: true }).defaultPrevented, init.key).toBe(true);
  }
  /** Letters choose a tool instead of going into the command line. */
  async function openShieldWithToolKeys(): Promise<void> {
    await activateWorkspace('shield');
    const autoType = document.querySelector<HTMLElement>('[data-shield-cli-autotype].active');
    autoType?.click();
    expect(document.querySelector('[data-shield-cli-autotype].active')).toBeNull();
  }
  afterEach(() => {
    closeSheet();
    closeDialog(about());
    vi.restoreAllMocks();
  });

  it('knows an open dialog and an open sheet', () => {
    expect(isLayerOpen()).toBe(false);
    openAbout();
    expect(isLayerOpen()).toBe(true);
    closeDialog(about());
    expect(isLayerOpen()).toBe(false);
    openSheet({ title: 'Sheet', closeLabel: 'Close', html: '' });
    expect(isLayerOpen()).toBe(true);
    closeSheet();
    expect(isLayerOpen()).toBe(false);
  });

  it('Hardware: Delete, Backspace, R and the history keys change nothing until it is closed', async () => {
    // One step back, so that undo and redo would both have something to do
    ctrl('z');
    await vi.waitFor(() => expect(modules()).toEqual(['bmp280']));
    const focused = state.active[0].instanceId;
    state.focusedId = focused;
    const before = [captureSnapshot(), projectSteps()];
    expect(projectSteps().every((n) => n > 0)).toBe(true);
    openAbout();
    for (const key of ['Delete', 'Backspace', 'r', 'R']) type({ key });
    pressHistoryKeys();
    await new Promise((done) => { setTimeout(done, 0); });
    expect([captureSnapshot(), projectSteps()]).toEqual(before);
    expect(quickRotate).not.toHaveBeenCalled();
    expect([state.focusedId, isLayerOpen()]).toEqual([focused, true]);

    closeDialog(about());
    press('r');
    expect(quickRotate).toHaveBeenCalledWith(focused, 90);
    press('Delete');
    expect(modules()).toEqual([]);
  });

  it('Shield: neither the board nor its tools and popovers change until it is closed', async () => {
    await openShieldWithToolKeys();
    placeTestPoint();
    press('r'); // turned and taken back: a step each way, and the point stays selected
    ctrl('z');
    const view = (): unknown[] => [
      JSON.stringify(state.shield), byId('btnUndo').disabled, byId('btnRedo').disabled,
      Array.from(document.querySelectorAll<HTMLElement>('[data-tool-mode].active')).map((el) => el.dataset.toolMode),
      document.querySelectorAll('.shield-popover').length
    ];
    const before = view();
    expect(before.slice(1, 3), 'one step each way').toEqual([false, false]);
    openAbout();
    const tools = ['w', 'v', 'x', 'd', 'n', 'g', 'f', 'r', 'Delete', 'Backspace'];
    for (const key of tools) type({ key });
    for (const key of ['L', 'B']) type({ key, shiftKey: true });
    pressHistoryKeys();
    expect(view()).toEqual(before);

    closeDialog(about());
    press('Delete');
    expect(testPoints(), 'it was selected all the time').toBe(0);
    press('w');
    expect(view()).not.toEqual(before);
  }, LAZY_LOAD_MS);

  it('Escape still closes the dialog, clears the selection and ends the tool in Shield', async () => {
    openAbout();
    type({ key: 'Escape' });
    expect([isLayerOpen(), about().classList.contains('hidden'), state.focusedId]).toEqual([false, true, null]);
    await openShieldWithToolKeys();
    press('w');
    const tool = (): string | undefined => document.querySelector<HTMLElement>('[data-tool-mode].active')?.dataset.toolMode;
    expect(tool()).toBe('route');
    openAbout();
    type({ key: 'Escape' });
    expect([isLayerOpen(), tool()]).toEqual([false, 'select']);
    // The view's own handler alone: it does not count on the dialog being closed before its turn.
    press('w');
    openAbout();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect([isLayerOpen(), tool()]).toEqual([true, 'select']);
  }, LAZY_LOAD_MS);

  it('Ctrl+S still saves the project, in both workspaces', async () => {
    const saved: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:kcomp-test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    for (const ws of ['hardware', 'shield'] as const) {
      await activateWorkspace(ws);
      openAbout();
      expect(type({ key: 's', ctrlKey: true }).defaultPrevented, ws).toBe(true);
      expect(isLayerOpen()).toBe(true);
      closeDialog(about());
    }
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatch(/\.kcomp\.json$/);
  }, LAZY_LOAD_MS);

  it('a field in the dialog keeps every key for itself', () => {
    openAbout();
    const field = document.createElement('input');
    byId<HTMLElement>('aboutModalBody').append(field);
    field.focus();
    const before = modules();
    for (const init of [{ key: 'r' }, { key: 'Delete' }, { key: 'Backspace' }, { key: 'z', ctrlKey: true }, { key: 'y', ctrlKey: true }]) {
      expect(type(init).defaultPrevented, init.key).toBe(false);
    }
    expect([modules(), quickRotate.mock.calls.length]).toEqual([before, 0]);
    field.remove();
  });
});

describe('#134 Ctrl+S from a text field', () => {
  let files: Blob[];
  beforeEach(() => {
    files = [];
    URL.createObjectURL = vi.fn((file: Blob) => { files.push(file); return 'blob:kcomp-test'; }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  afterEach(() => {
    closeDialog(byId<HTMLElement>('printModal'));
    vi.restoreAllMocks();
  });

  const inField = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement!.dispatchEvent(ev);
    return ev;
  };
  /** The browser sends `change` when a field with a new text loses the focus, jsdom does not. */
  function typeInto(sel: string, text: string): HTMLInputElement {
    const field = document.querySelector<HTMLInputElement>(sel)!;
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.addEventListener('blur', () => field.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
    return field;
  }
  /** Presses Ctrl+S in the focused field: one file, and nothing for the browser. */
  async function savedFile(): Promise<ProjectDocument> {
    const before = files.length;
    expect(inField('s', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(files.length - before, 'saves once').toBe(1);
    return new Promise((done) => {
      const reader = new FileReader();
      reader.onload = () => done(JSON.parse(String(reader.result)) as ProjectDocument);
      reader.readAsText(files[files.length - 1]);
    });
  }

  it('project name and catalog search: saves once, the field keeps text and focus', async () => {
    const name = typeInto('#projectNameInput', 'My board');
    expect((await savedFile()).name).toBe('My board');
    expect(document.activeElement).toBe(name);
    const search = typeInto('#searchInput', 'led');
    await savedFile();
    expect([document.activeElement === search, search.value]).toEqual([true, 'led']);
  });

  it('project charter: what was typed is in the file, the dialog stays open and the focus in its field', async () => {
    openProjectCharter();
    const field = typeInto('[data-ch-field="teamName"]', 'Team Alpha');
    expect((await savedFile()).proposal?.teamName).toBe('Team Alpha');
    expect([isLayerOpen(), document.activeElement === field]).toEqual([true, true]);
  });

  it('Shield: a position that counts only on leaving the field is in the file, and the field has the focus after each redraw', async () => {
    await activateWorkspace('shield');
    placeTestPoint();
    const X = '[data-opt-part-x]';
    const old = typeInto(X, '1200');
    const steps = projectSteps();
    const point = (await savedFile()).nodes[0].shield!.parts.find((p) => p.footprintId === 'TestPoint_1mm')!;
    expect(point.xUm, '1200 mil').toBe(30_480);
    const hasFocus = (): boolean => document.activeElement === document.querySelector(X);
    expect([old.isConnected, hasFocus()]).toEqual([false, true]);
    // The shell asks for one more redraw 180 ms after an edit; the field stays the same one then (#135)
    const second = document.activeElement!;
    const redrawn = vi.fn();
    appBus.on('workspace:updated', redrawn);
    await vi.waitFor(() => expect(redrawn).toHaveBeenCalled());
    expect([second.isConnected, hasFocus()]).toEqual([true, true]);
    inField('Backspace');
    expect([testPoints(), projectSteps()]).toEqual([1, steps]);
  }, LAZY_LOAD_MS);

  it('every other key stays with the field', () => {
    typeInto('#searchInput', 'led');
    const before = [modules(), projectSteps()];
    for (const key of ['r', 's', 'Delete', 'Backspace']) expect(inField(key).defaultPrevented, key).toBe(false);
    for (const key of ['z', 'y', 'a', 'c', 'v', 'x']) expect(inField(key, { ctrlKey: true }).defaultPrevented, key).toBe(false);
    expect([modules(), projectSteps(), files.length, quickRotate.mock.calls.length]).toEqual([...before, 0, 0]);
  });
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

describe('#132 another design starts with an empty Shield and no steps', () => {
  const NO_STEPS = [true, true];
  const locked = (): boolean[] => [byId('btnUndo').disabled, byId('btnRedo').disabled];
  const savedTestPoints = (): number =>
    (JSON.parse(captureSnapshot()) as ProjectDocument).nodes[0].shield?.parts.filter((p) => p.footprintId === 'TestPoint_1mm').length ?? 0;

  /** Two modules and a test point in Shield, back in Hardware. */
  async function designWithTestPoint(): Promise<void> {
    await activateWorkspace('shield');
    placeTestPoint();
    expect([testPoints(), locked()]).toEqual([1, [false, true]]);
    await activateWorkspace('hardware');
  }
  /** ↶ or ↷ of the project: in Hardware, then back to Shield. */
  async function projectStep(keyName: 'z' | 'y', expected: string[]): Promise<void> {
    await activateWorkspace('hardware');
    ctrl(keyName);
    await vi.waitFor(() => expect(modules()).toEqual(expected));
    await activateWorkspace('shield');
  }

  it('New design: the old parts and steps are gone, and the next edit saves the new part only', async () => {
    await designWithTestPoint();
    byId('btnNewDesign').click();
    await activateWorkspace('shield');
    expect([testPoints(), locked()]).toEqual([0, NO_STEPS]);
    placeTestPoint(420);
    expect([testPoints(), savedTestPoints()]).toEqual([1, 1]);
    ctrl('z');
    expect([testPoints(), byId('btnUndo').disabled]).toEqual([0, true]);
  }, LAZY_LOAD_MS);

  it('New design while Shield is open, with a selection there', async () => {
    await activateWorkspace('shield');
    placeTestPoint();
    byId('btnNewDesign').click();
    expect([testPoints(), modules(), locked()]).toEqual([0, [], NO_STEPS]);
    press('Delete');
    expect(locked(), 'nothing is selected any more').toEqual(NO_STEPS);
  }, LAZY_LOAD_MS);

  it('the empty Shield keeps no selection of the old one', () => {
    const store = new ShieldSessionStore();
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    const part = store.placeNewPart('TestPoint_1mm', 10_000, 10_000)!;
    store.selectGroupRect(part.xUm - 2000, part.yUm - 2000, part.xUm + 2000, part.yUm + 2000);
    store.selectedTraceId = 'trace_of_the_old_design';
    expect(isGroupSelectionEmpty(store.groupSelection)).toBe(false);
    state.shield = null;
    store.hydrateForBoard(getBoardById('kcomp-v2')!);
    expect([isGroupSelectionEmpty(store.groupSelection), store.selectedTraceId, store.selectedPartId]).toEqual([true, null, null]);
    store.dispose();
  });

  it('undo of New design brings the old Shield back, redo empties it again', async () => {
    const before = modules();
    await designWithTestPoint();
    byId('btnNewDesign').click();
    await activateWorkspace('shield');
    await projectStep('z', before);
    expect(testPoints()).toBe(1);
    await projectStep('y', []);
    expect([testPoints(), locked()]).toEqual([0, NO_STEPS]);
  }, LAZY_LOAD_MS);

  it('without opening Shield in between, undo of New design also keeps the steps, and redo still empties it', async () => {
    const before = modules();
    await designWithTestPoint();
    byId('btnNewDesign').click();
    await projectStep('z', before);
    expect([testPoints(), locked()]).toEqual([1, [false, true]]);
    await projectStep('y', []);
    expect([testPoints(), locked()]).toEqual([0, NO_STEPS]);
  }, LAZY_LOAD_MS);

  it('a project file without Shield starts empty, undo brings the old one back', async () => {
    const plain = JSON.parse(captureSnapshot()) as ProjectDocument;
    expect(plain.nodes[0].shield).toBeUndefined();
    const before = modules();
    await designWithTestPoint();
    await applyProjectDocument({ ...plain, nodes: [{ ...plain.nodes[0], modules: plain.nodes[0].modules.slice(0, 1) }] });
    await activateWorkspace('shield');
    expect([testPoints(), modules(), locked()]).toEqual([0, ['bmp280'], NO_STEPS]);
    await projectStep('z', before);
    expect(testPoints()).toBe(1);
  }, LAZY_LOAD_MS);

  it('a project file whose Shield looks the same does not take over the steps', async () => {
    await activateWorkspace('shield');
    const file = captureSnapshot();
    placeTestPoint();
    ctrl('z');
    expect(locked()).toEqual([true, false]);
    await applyProjectDocument(JSON.parse(file));
    expect(locked()).toEqual(NO_STEPS);
    ctrl('y');
    expect(testPoints()).toBe(0);
  }, LAZY_LOAD_MS);

  it('a preset leaves neither Shield nor circuit, undo brings both back', async () => {
    const before = modules();
    state.circuit = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'resistor').doc;
    await designWithTestPoint();
    await loadPreset('env_station');
    expect([state.circuit, state.shield]).toEqual([null, null]);
    const preset = modules();
    await activateWorkspace('shield');
    expect([testPoints(), locked()]).toEqual([0, NO_STEPS]);
    expect(state.shield!.parts.some((p) => p.sourceCircuitPartId)).toBe(false);
    await projectStep('z', before);
    expect([testPoints(), state.circuit!.parts.length]).toEqual([1, 1]);
    await projectStep('y', preset);
    expect([testPoints(), state.circuit]).toEqual([0, null]);
  }, LAZY_LOAD_MS);

  it('a preset leaves neither technique blocks nor the charter, undo brings both back', async () => {
    const before = modules();
    addCodeBlock('toggle');
    state.editingBlockId = state.codeBlocks[0].blockId;
    state.proposal = { ...createEmptyProposal(), teamName: 'Team Alpha' };
    await loadPreset('env_station');
    expect([state.codeBlocks, state.editingBlockId, hasProposalContent(state.proposal)]).toEqual([[], null, false]);
    const preset = modules();
    await projectStep('z', before);
    expect([state.codeBlocks.map((b) => b.type), state.proposal.teamName]).toEqual([['toggle'], 'Team Alpha']);
    await projectStep('y', preset);
    expect([state.codeBlocks, hasProposalContent(state.proposal)]).toEqual([[], false]);
  }, LAZY_LOAD_MS);

  it('a preset gives the same project, whatever was open before', async () => {
    resetToNewDesign({ silent: true });
    await loadPreset('env_station');
    const fromBlank = captureSnapshot();
    await addComponent('joystick-2axis');
    addCodeBlock('toggle');
    Object.assign(state, {
      projectName: 'Old', powerRailMode: 'rail', circuit: addDiscretePart(createEmptyCircuit('kcomp-v2'), 'resistor').doc,
      proposal: { ...createEmptyProposal(), student1: 'S' }
    });
    for (const id of Object.keys(state.onboard)) state.onboard[id] = true;
    await designWithTestPoint();
    await loadPreset('env_station');
    expect(captureSnapshot()).toBe(fromBlank);
  }, LAZY_LOAD_MS);

  it('a project undo to a step before Shield was first opened empties it, redo brings it back', async () => {
    const before = modules();
    await designWithTestPoint();
    await projectStep('z', before.slice(0, 1));
    expect([testPoints(), locked()]).toEqual([0, NO_STEPS]);
    await projectStep('y', before);
    expect(testPoints()).toBe(1);
  }, LAZY_LOAD_MS);

  it('undo and redo that leave the Shield alone keep its steps (#130)', async () => {
    const before = modules();
    await designWithTestPoint();
    removeComponent(state.active[1].instanceId);
    await projectStep('z', before);
    expect([testPoints(), locked()]).toEqual([1, [false, true]]);
    ctrl('z');
    expect(testPoints()).toBe(0);
  }, LAZY_LOAD_MS);
});
