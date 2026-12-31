// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C1: the rules of project-changes.test.ts on the real page. Buttons and fields, pictures that load slowly or not at all,
// the draft, the message with *Undo*, and the Shield tab.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boardOf, getBoardById } from '../boards';
import { getCompDef } from '../core/hardware';
import { state } from '../store/state';
import { t } from '../i18n';
import { projectStore } from '../store';
import {
  addCodeBlock, addComponent, loadPreset, openProject, performRedo, performUndo, removeComponent, resetToNewDesign, serializeProjectDocument,
  setPowerRailMode, setShield, switchProjectBoard, toggleDipSwitch, toggleOnboardComponent
} from '../store/project';
import type { ProjectDocument } from '../types';
import { followProject } from '../app-wiring';
import { forgetBoardArt } from '../ui/design-art';
import { openDraft } from '../ui/draft';
import { NOT_OPENED } from '../ui/open-outcome';
import { announceStartupProject } from '../ui/project-actions';
import { rotateModule } from '../ui/workbench/module-actions';
import { activateWorkspace } from '../workspaces';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { art, byId, DRAFT_MS, readDraft, startApp, toasts, type } from './helpers/project-app';
import { projectFile } from './helpers/project-file';
import { captureSnapshot, derive } from './helpers/project-state';
import { addTwoModules, blockId, expectOneStep, instanceId, modules, putCircuit, steps } from './helpers/project-steps';
import { pause, until } from './helpers/waiting';
import { forgetComponentArt } from '../ui/component-art';

const design = (): ProjectDocument['nodes'] => serializeProjectDocument().nodes;
const messages = (): string[] => toasts.map((toast) => toast.msg);

beforeEach(() => startApp());

describe('the buttons of the canvas and the topbar: one step each', () => {
  const BUTTONS: ReadonlyArray<{ name: string; board?: string; prepare?: () => unknown; run: () => unknown }> = [
    { name: 'supply mode', prepare: addTwoModules, run: () => byId('btnPowerRailMode').click() },
    { name: 'mode of the display', prepare: () => toggleOnboardComponent('onboard_oled'), run: () => byId('btnOledMode').click() },
    { name: 'turn a module', prepare: addTwoModules, run: () => rotateModule(state.active[0].instanceId, 90) },
    { name: 'tidy up', prepare: addTwoModules, run: () => byId('btnAutoLayout').click() },
    {
      name: 'reset positions', prepare: async () => { await addTwoModules(); byId('btnAutoLayout').click(); },
      run: () => byId('btnResetPositions').click()
    },
    { name: 'breadboard carrier', board: 'esp32-s3-devkit', run: () => byId('btnCarrierToggle').click() },
    { name: 'code profile', board: 'esp32-s3-devkit', run: () => type(byId<HTMLSelectElement>('codeProfileSelect'), 'micropython-esp32') }
  ];
  for (const { name, board, prepare, run } of BUTTONS) {
    it(name, async () => {
      if (board) await startApp(board);
      await prepare?.();
      await expectOneStep(run);
    });
  }
});

describe('project name and settings of the view', () => {
  it('typing and switching are no steps, undo of the design leaves them alone and shows the right name', async () => {
    const field = byId<HTMLInputElement>('projectNameInput');
    await addComponent('bmp280');
    type(field, 'Station');
    for (const button of ['btnWireMode', 'btnSnapGrid', 'btnCodeHints']) byId(button).click();
    const texts = (): unknown[] => [state.projectName, field.value, state.wireMode, state.snapToGrid, state.codeHints];
    expect([texts(), steps()]).toEqual([['Station', 'Station', 'curved', false, false], [1, 0]]);
    await performUndo();
    expect([modules(), texts()]).toEqual([[], ['Station', 'Station', 'curved', false, false]]);
    await performRedo();
    resetToNewDesign();
    expect(field.value).toBe('');
    await performUndo();
    expect(field.value).toBe('Station');
  });
});

describe('fields of technique blocks and the code profile', () => {
  const openEditor = (): HTMLInputElement => {
    addCodeBlock('timer');
    document.querySelector<HTMLElement>(`[data-cb-edit="${blockId()}"]`)!.click();
    return document.querySelector<HTMLInputElement>('#codeBlockEditor [data-cb-key="name"]')!;
  };
  const nameOf = (): unknown => state.codeBlocks[0].config.name;

  it('one visit of a field is one step, the next visit another one', async () => {
    const field = openEditor();
    const start = nameOf();
    const [undo] = steps();
    for (const text of ['b', 'bl', 'blink']) type(field, text);
    expect([nameOf(), steps()[0]]).toEqual(['blink', undo + 1]);
    field.blur();
    for (const text of ['blinkA', 'blinkAB']) type(field, text);
    expect([nameOf(), steps()[0]]).toEqual(['blinkAB', undo + 2]);
    await performUndo();
    expect(nameOf()).toBe('blink');
    await performUndo();
    expect(nameOf()).toBe(start);
    expect(document.querySelector<HTMLInputElement>('#codeBlockEditor [data-cb-key="name"]')!.value, 'the editor stays open').toBe(String(start));
  });

  it('typed back to what it was: no step', () => {
    const field = openEditor();
    const [undo] = steps();
    const start = String(nameOf());
    for (const text of ['x', 'xy', start]) type(field, text);
    expect([nameOf(), steps()[0]]).toEqual([start, undo]);
  });

  it('the list of the code profiles follows undo and redo', async () => {
    await startApp('esp32-s3-devkit');
    const list = byId<HTMLSelectElement>('codeProfileSelect');
    type(list, 'micropython-esp32');
    await performUndo();
    expect([state.codeProfile, list.value]).toEqual(['generic-scaffold', 'generic-scaffold']);
    await performRedo();
    expect([state.codeProfile, list.value]).toEqual(['micropython-esp32', 'micropython-esp32']);
  });
});

describe('another board', () => {
  const confirm = vi.fn(() => true);
  beforeEach(() => { confirm.mockClear(); vi.stubGlobal('confirm', confirm); });
  const choose = async (boardId: string): Promise<void> => {
    type(byId<HTMLSelectElement>('boardSelect'), boardId);
    await until(() => expect(state.boardId).toBe(boardId));
  };

  it('clears modules, circuit and Shield, asks before, and undo brings all of it back', async () => {
    await addComponent('bmp280');
    putCircuit('resistor');
    new ShieldSessionStore().hydrateForBoard(boardOf(state));
    const before = design();
    expect(before[0].shield).toBeDefined();
    await choose('esp32-s3-devkit');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect([modules(), state.circuit, state.shield]).toEqual([[], null, null]);
    await performUndo();
    expect(design()).toEqual(before);
  });

  it('asks for a circuit alone too, but not for an empty design', async () => {
    await choose('esp32-s3-devkit');
    await choose('kcomp-v2');
    expect(confirm).not.toHaveBeenCalled();
    putCircuit('resistor');
    await choose('esp32-s3-devkit');
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe('pictures that take time or do not arrive', () => {
  beforeEach(() => { forgetComponentArt(); });

  it('two quick clicks on a module that may exist once: one module, one step', async () => {
    art.delayMs = 20;
    const first = addComponent('bmp280');
    await pause(5);
    await Promise.all([first, addComponent('bmp280')]);
    expect([modules(), steps()]).toEqual([['bmp280'], [1, 0]]);
  });

  it('a change while a module loads keeps the order of the steps', async () => {
    art.delayMs = 20;
    const adding = addComponent('bmp280');
    await pause(5);
    setPowerRailMode('rail');
    await adding;
    await performUndo();
    expect([modules(), state.powerRailMode]).toEqual([[], 'rail']);
    await performUndo();
    expect([modules(), state.powerRailMode]).toEqual([[], 'smart']);
  });

  it('undo pressed again while the first one loads: two steps back, and redo knows both', async () => {
    await addComponent('bmp280');
    const one = captureSnapshot();
    await loadPreset('esp32_iot_starter');
    const two = captureSnapshot();
    forgetComponentArt();
    art.delayMs = 20;
    await Promise.all([performUndo(), pause(5).then(() => performUndo())]);
    expect([modules(), steps()]).toEqual([[], [0, 2]]);
    await performRedo();
    expect(captureSnapshot()).toBe(one);
    await performRedo();
    expect(captureSnapshot()).toBe(two);
  });

  it('a change while an undo loads is not lost', async () => {
    await addComponent('bmp280');
    removeComponent(instanceId());
    forgetComponentArt();
    art.delayMs = 20;
    const undoing = performUndo();
    await pause(5);
    toggleDipSwitch(2);
    await undoing;
    expect(state.onboard.onboard_led).toBe(true);
    await performUndo();
    expect(state.onboard.onboard_led).toBe(false);
  });

  it('a change while another board loads is in the step of the switch', async () => {
    await startApp();
    art.delayMs = 20;
    const switching = switchProjectBoard('tinyarcbuddy');
    await pause(5);
    toggleDipSwitch(2);
    const before = captureSnapshot();
    await switching;
    expect(state.boardId).toBe('tinyarcbuddy');
    await performUndo();
    expect(captureSnapshot()).toBe(before);
  });

  it('of two boards the one chosen last wins', async () => {
    art.delayMs = 30;
    const first = switchProjectBoard('tinyarcbuddy');
    await pause(5);
    art.delayMs = 0;
    await Promise.all([first, switchProjectBoard('esp32-s3-devkit')]);
    expect(state.boardId).toBe('esp32-s3-devkit');
  });

  it('a file with a module whose picture is missing opens completely', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await addTwoModules();
    type(byId<HTMLInputElement>('projectNameInput'), 'Complete');
    const doc = serializeProjectDocument();
    resetToNewDesign();
    forgetComponentArt();
    art.missing = [getCompDef('bmp280')!.svgFile];
    expect(await openProject(doc)).toEqual({ loaded: true, notes: [] });
    expect([modules(), state.projectName]).toEqual([['bmp280', 'joystick-2axis'], 'Complete']);
  });

  it('a module whose picture is missing is added all the same', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    art.missing = [getCompDef('bmp280')!.svgFile];
    await addComponent('bmp280');
    expect([modules(), steps()]).toEqual([['bmp280'], [1, 0]]);
  });

  it('a board whose picture is missing changes nothing and says so', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await startApp();
    await addComponent('bmp280');
    const doc = serializeProjectDocument();
    const before = [captureSnapshot(), steps()];
    art.missing = ['/tinyarcbuddy/'];
    toasts.length = 0;
    expect(await switchProjectBoard('tinyarcbuddy')).toBe(false);
    expect(await openProject({ ...doc, nodes: [{ ...doc.nodes[0], boardId: 'tinyarcbuddy', modules: [] }] })).toEqual({ loaded: false, notes: [] });
    expect([captureSnapshot(), steps()]).toEqual(before);
    expect(messages()).toHaveLength(2);
  });

  it('undo to a board whose picture is missing keeps its step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await startApp('tinyarcbuddy');
    await switchProjectBoard('kcomp-v2');
    const before = [captureSnapshot(), steps()];
    forgetBoardArt();
    art.missing = ['/tinyarcbuddy/'];
    await performUndo();
    expect([captureSnapshot(), steps(), state.boardId]).toEqual([...before, 'kcomp-v2']);
    expect(messages().at(-1)).toBe(t('toast.boardArtMissing', { board: getBoardById('tinyarcbuddy')!.shortName }));
  });
});

describe('the draft', () => {
  beforeEach(() => { vi.useFakeTimers(); return () => { vi.useRealTimers(); }; });

  it('is the project a moment after every change, however it came about', async () => {
    const field = byId<HTMLInputElement>('projectNameInput');
    for (const change of [
      () => addComponent('bmp280'),
      () => type(field, 'Station'),
      () => byId('btnWireMode').click(),
      () => putCircuit('resistor'),
      () => { new ShieldSessionStore().hydrateForBoard(boardOf(state)); },
      () => performUndo(),
      () => performRedo(),
      () => loadPreset('env_station')
    ]) {
      await change();
      await vi.advanceTimersByTimeAsync(DRAFT_MS * 2);
      expect(readDraft()).toEqual(JSON.parse(captureSnapshot()));
    }
  });

  it('goes at once with New design', async () => {
    await addComponent('bmp280');
    await vi.advanceTimersByTimeAsync(DRAFT_MS);
    expect(readDraft()).not.toBeNull();
    resetToNewDesign();
    expect(readDraft()).toBeNull();
    await vi.advanceTimersByTimeAsync(DRAFT_MS * 2);
    expect(readDraft()).toBeNull();
  });

  describe('that does not open at the start (#243)', () => {
    const saved = projectFile({ boardId: 'esp32-s3-devkit', modules: [{ compId: 'bmp280', pinMap: {} }] });
    const withBoard = (doc: ProjectDocument, boardId: string): ProjectDocument => ({ ...doc, nodes: doc.nodes.map((node) => ({ ...node, boardId })) });
    const notRestored = (reason: string): string => [t('open.draftFailed'), reason, t('open.draftStays')].join(' ');
    /** The start of the app with this draft: opens it, says what came of it, and follows the project from then on. */
    async function startWith(draft: unknown): Promise<string> {
      localStorage.setItem('kcomp_autosave_v1', JSON.stringify(draft));
      announceStartupProject(NOT_OPENED, await openDraft());
      followProject();
      await vi.advanceTimersByTimeAsync(DRAFT_MS * 2);
      return byId('statusToast').firstChild!.textContent!;
    }

    it.each([
      ['a picture is missing', saved, () => t('open.draftWaits')],
      ['a field is wrong', { ...saved, name: 5 }, () => notRestored(t('open.wrongField', { place: 'name', expected: t('open.expected.text') }))],
      ['nobody knows the board', withBoard(saved, 'board-x'), () => notRestored(t('open.unknownBoard', { board: 'board-x' }))]
    ])('stays and is announced, and the next change takes its place: %s', async (_why, draft, message) => {
      art.missing = ['/esp32-s3-devkit/'];
      expect(await startWith(draft)).toBe(message());
      expect(readDraft()).toEqual(draft);
      await addComponent('bmp280');
      await vi.advanceTimersByTimeAsync(DRAFT_MS * 2);
      expect(readDraft()).toEqual(JSON.parse(captureSnapshot()));
    });

    it.each<[string, () => unknown]>([
      ['a look at the Shield', () => new ShieldSessionStore().hydrateForBoard(boardOf(state))],
      ['a setting of the view', () => byId('btnSnapGrid').click()],
      ['another board', () => switchProjectBoard('tinyarcbuddy')]
    ])('stays as long as there is nothing to take its place: %s (#245)', async (_what, look) => {
      const draft = withBoard(saved, 'board-x');
      await startWith(draft);
      const before = captureSnapshot();
      await look();
      await vi.advanceTimersByTimeAsync(DRAFT_MS * 2);
      expect(captureSnapshot()).not.toBe(before);
      expect(readDraft()).toEqual(draft);
    });

    it('is there again at the next start', async () => {
      art.missing = ['/esp32-s3-devkit/'];
      await startWith(saved);
      art.missing = [];
      expect(await startWith(readDraft())).toBe(t('toast.restoredAutoSave'));
      expect([state.boardId, modules()]).toEqual(['esp32-s3-devkit', ['bmp280']]);
    });
  });
});

describe('the Shield tab', () => {
  it('what changes there is in the derived data a moment later', async () => {
    await addComponent('bmp280');
    putCircuit('resistor');
    await activateWorkspace('shield');
    await until(() => expect(projectStore.getDerived()).toEqual(derive()));
    // A step there can change the circuit, too.
    setShield({ ...state.shield! }, { ...state.circuit!, parts: state.circuit!.parts.map((p) => ({ ...p, refDes: 'R7', pinNets: { '1': 'NET_GND' } })) });
    await until(() => expect(projectStore.getDerived()).toEqual(derive()));
    expect(projectStore.getDerived().netlist.nets.find((n) => n.id === 'NET_GND')!.partEndpoints.map((e) => e.refDes)).toEqual(['R7']);
    toggleDipSwitch(2);
    await until(() => expect(projectStore.getDerived()).toEqual(derive()));
    await activateWorkspace('hardware');
  });
});

describe('what the user is told', () => {
  it('"Undo" in the message after removing a module brings it back', async () => {
    await addTwoModules();
    const before = design();
    removeComponent(instanceId());
    toasts.at(-1)!.onAction!();
    await until(() => expect(design()).toEqual(before));
    expect(messages().at(-1)).toBe(t('toast.undo'));
  });
});
