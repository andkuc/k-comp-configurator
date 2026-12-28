// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C1: what holds for every change of the project, whoever makes it. One undo step when something changed and none when
// not, undo and redo to the exact state, derived data that match, and names and settings that no undo of the design takes
// back. Without a page; what the user clicks is in project-changes-app.test.ts.
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, boardOf, getActiveBoard, getBoardPresets, listBoards, setActiveBoard } from '../boards';
import { connectToJack, createEmptyCircuit } from '../core/circuit';
import { getCompDef, getInstancePowerRail, getSuitableBoardPins, isFreePin } from '../core/hardware';
import { createEmptyProposal } from '../core/proposal';
import { createShieldFromBoard } from '../core/shield';
import { state } from '../core/state';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import * as projectApi from '../store/project';
import type { ProjectDocument, ProjectState } from '../types';
import { resetWireWaypoints } from '../ui/workbench/wire-layer';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { captureSnapshot, derive, state as writable } from './helpers/project-state';
import { addTwoModules, blockId, circuitOf, expectOneStep, instanceId, modules, putCircuit, steps } from './helpers/project-steps';
import { resetArchEnv } from './helpers/test-env';

const {
  activateOptionalPin, addCodeBlock, addComponent, canRedoProject, canUndoProject, changeProject, clearProposal, connectModulePin,
  deactivateOptionalPin, editModule, editProposal, loadPreset, moveToI2CHeader, openProject, performRedo, performUndo,
  placePlannedComponent, planModulePlacement, reassignComponentPin, removeCodeBlock, removeComponent, resetToNewDesign,
  serializeProjectDocument, setCarrierEnabled, setCircuit, setCodeBlockField, setCodeProfile, setInstanceI2CAddress, setInstancePowerRail,
  setOnboardVariant, setPowerRailMode, setProjectName, setViewSetting, setWirePath, switchProjectBoard, toggleDipSwitch,
  toggleOnboardComponent
} = projectApi;

const design = (): ProjectDocument['nodes'] => serializeProjectDocument().nodes;
/** A board pin the first module could use for `pinId` instead of the one it has. */
function otherPin(pinId: string): string {
  const [inst] = state.active;
  const def = getCompDef(inst.compId)!;
  const pins = getSuitableBoardPins(state, { spec: def.pins.find((p) => p.id === pinId)!, def, instanceId: inst.instanceId });
  return pins.find((p) => isFreePin(p) && p.id !== inst.pinMap[pinId])!.id;
}
const otherHeader = (): string => Object.keys(getActiveBoard().i2cHeaders).find((key) => key !== state.active[0].i2cHeader)!;

/** An empty project; without a page every picture counts as there. */
function startProject(boardId = 'kcomp-v2'): void {
  resetArchEnv(boardId);
  Object.assign(writable, {
    shield: null, circuit: null, projectName: '', onboardVariants: {}, wireMode: 'smart', snapToGrid: true, codeHints: true, powerRailMode: 'smart', nextInst: 1
  });
  clearProposal();
  projectStore.reset();
}

interface Action {
  readonly name: string;
  /** The exported action this entry stands for (completeness below). */
  readonly covers?: string;
  readonly board?: string;
  readonly prepare?: () => unknown;
  readonly run: () => unknown;
}

/** Every one of them changes the design. */
const EFFECTIVE: ReadonlyArray<Action> = [
  { name: 'add a module', covers: 'addComponent', run: () => addComponent('bmp280') },
  {
    name: 'place a planned module', covers: 'placePlannedComponent',
    run: () => { const plan = planModulePlacement('bmp280'); if (!plan.blockedReason) placePlannedComponent(plan, { customPos: { x: 24, y: 24 }, rotation: 90 }); }
  },
  { name: 'remove a module', covers: 'removeComponent', prepare: addTwoModules, run: () => removeComponent(instanceId()) },
  { name: 'move a pin', covers: 'reassignComponentPin', prepare: () => addComponent('sg90-180'), run: () => reassignComponentPin(instanceId(), 'PWM', otherPin('PWM')) },
  {
    name: 'move a wire to a rail', covers: 'connectModulePin', prepare: addTwoModules,
    run: () => connectModulePin(instanceId(1), 'GND', { boardPinId: 'PWR_GND1', attachment: { kind: 'board-breadboard', forceRail: true } })
  },
  {
    name: 'switch a part of the board off for a pin', prepare: async () => { toggleDipSwitch(2); await addTwoModules(); },
    run: () => connectModulePin(instanceId(1), 'SW', { boardPinId: getActiveBoard().dipSwitches!.find((d) => d.id === 2)!.pin, freesOnboardId: 'onboard_led' })
  },
  { name: 'move a module to another I2C header', covers: 'moveToI2CHeader', prepare: addTwoModules, run: () => moveToI2CHeader(instanceId(), otherHeader()) },
  { name: 'draw a wire', covers: 'setWirePath', prepare: addTwoModules, run: () => setWirePath(instanceId(1), 'VRX', [{ x: 300, y: 200 }, { x: 300, y: 260 }]) },
  { name: 'connect an optional pin', covers: 'activateOptionalPin', prepare: addTwoModules, run: () => activateOptionalPin(instanceId(1), 'SW') },
  {
    name: 'disconnect an optional pin', covers: 'deactivateOptionalPin',
    prepare: async () => { await addTwoModules(); activateOptionalPin(instanceId(1), 'SW'); }, run: () => deactivateOptionalPin(instanceId(1), 'SW')
  },
  {
    name: 'choose the other supply rail', covers: 'setInstancePowerRail', prepare: addTwoModules,
    run: () => setInstancePowerRail(instanceId(), getInstancePowerRail(boardOf(state), state.active[0]) === '5V' ? '3V3' : '5V')
  },
  { name: 'choose another I2C address', covers: 'setInstanceI2CAddress', prepare: addTwoModules, run: () => setInstanceI2CAddress(instanceId(), '0x77') },
  { name: 'supply over the breadboard rails', covers: 'setPowerRailMode', prepare: addTwoModules, run: () => setPowerRailMode('rail') },
  { name: 'switch a DIP switch', covers: 'toggleDipSwitch', run: () => toggleDipSwitch(2) },
  { name: 'switch a part of the board', covers: 'toggleOnboardComponent', run: () => toggleOnboardComponent('onboard_oled') },
  { name: 'another mode of the display', covers: 'setOnboardVariant', run: () => setOnboardVariant('onboard_oled', 'paged') },
  { name: 'the breadboard carrier', covers: 'setCarrierEnabled', board: 'esp32-s3-devkit', run: () => setCarrierEnabled(!state.carrierEnabled) },
  { name: 'another code profile', covers: 'setCodeProfile', board: 'esp32-s3-devkit', run: () => setCodeProfile('micropython-esp32') },
  { name: 'add a technique block', covers: 'addCodeBlock', run: () => addCodeBlock('timer') },
  { name: 'remove a technique block', covers: 'removeCodeBlock', prepare: () => addCodeBlock('timer'), run: () => removeCodeBlock(blockId()) },
  { name: 'a field of a technique block', covers: 'setCodeBlockField', prepare: () => addCodeBlock('toggle'), run: () => setCodeBlockField(blockId(), 'varName', 'lightOn') },
  { name: 'a circuit', covers: 'setCircuit', run: () => setCircuit(circuitOf('resistor')) },
  {
    name: 'empty the charter', covers: 'clearProposal',
    prepare: () => editProposal((proposal) => { proposal.teamName = 'Team 1'; }), run: () => clearProposal()
  },
  { name: 'another board', covers: 'switchProjectBoard', prepare: addTwoModules, run: () => switchProjectBoard('esp32-s3-devkit') },
  { name: 'a preset', covers: 'loadPreset', prepare: addTwoModules, run: () => loadPreset('env_station') },
  { name: 'a preset for another board', prepare: addTwoModules, run: () => loadPreset('esp32_iot_starter') },
  { name: 'New design', covers: 'resetToNewDesign', prepare: addTwoModules, run: () => resetToNewDesign() },
  {
    name: 'open a file', covers: 'openProject', prepare: addTwoModules,
    run: () => { const doc = serializeProjectDocument(); return openProject({ ...doc, nodes: [{ ...doc.nodes[0], modules: doc.nodes[0].modules.slice(1) }] }); }
  }
];

/** None of them changes anything. */
const WITHOUT_EFFECT: ReadonlyArray<Action> = [
  { name: 'add an unknown module', run: () => addComponent('no-such-module') },
  { name: 'add a module that may exist only once', run: () => addComponent('bmp280') },
  { name: 'remove an unknown module', run: () => removeComponent('inst_999') },
  { name: 'the supply mode that is already set', run: () => setPowerRailMode('smart') },
  { name: 'the supply rail that is already set', run: () => setInstancePowerRail(instanceId(), getInstancePowerRail(boardOf(state), state.active[0])!) },
  { name: 'the I2C address that is already set', run: () => setInstanceI2CAddress(instanceId(), getCompDef('bmp280')!.i2cAddr!) },
  { name: 'the pin that is already connected', run: () => reassignComponentPin(instanceId(1), 'VRX', state.active[1].pinMap.VRX!) },
  { name: 'a wire dropped where it was', run: () => connectModulePin(instanceId(1), 'VRX', { boardPinId: state.active[1].pinMap.VRX! }) },
  { name: 'the I2C header the module is on', run: () => moveToI2CHeader(instanceId(), state.active[0].i2cHeader!) },
  { name: 'an unknown DIP switch', run: () => toggleDipSwitch(99) },
  { name: 'an unknown part of the board', run: () => toggleOnboardComponent('no-such-part') },
  { name: 'an unknown technique block', run: () => { addCodeBlock('no-such-block'); removeCodeBlock('blk_999'); } },
  { name: 'the circuit as it is', prepare: () => putCircuit('resistor'), run: () => setCircuit(JSON.parse(JSON.stringify(state.circuit))) },
  { name: 'reset wires that were never drawn', run: () => resetWireWaypoints(instanceId(), 'VRX') },
  { name: 'the board that is already there', run: () => switchProjectBoard('kcomp-v2') },
  { name: 'an unknown preset', run: () => loadPreset('no-such-preset') }
];

beforeEach(() => startProject());

describe('every change is one step', () => {
  for (const { name, board, prepare, run } of EFFECTIVE) {
    it(name, async () => {
      if (board) startProject(board);
      await prepare?.();
      await expectOneStep(run);
    });
  }

  it('the list above has every action the project offers', () => {
    const covered = EFFECTIVE.map((a) => a.covers).filter(Boolean);
    const reads = [
      'planModulePlacement', 'prepareModulePlacement', 'canRedoProject', 'canUndoProject', 'getHistoryDepth', 'buildProjectExportDocument',
      'getProjectExportFilename', 'hasHardware', 'isEmptyProject', 'serializeProjectDocument'
    ];
    const testedBelow = ['setProjectName', 'editProposal', 'setViewSetting', 'setShield', 'performUndo', 'performRedo'];
    const partOfOthers = ['changeProject', 'editModule', 'appendCodeBlock', 'startProject'];
    expect(Object.keys(projectApi).filter((name) => ![...covered, ...reads, ...testedBelow, ...partOfOthers].includes(name))).toEqual([]);
  });

  it('an edit that fails halfway can be undone, an edit in an edit is refused', async () => {
    await addComponent('bmp280');
    const before = captureSnapshot();
    expect(() => changeProject((p) => {
      p.active = [];
      changeProject(() => {});
    })).toThrow(/inside of an edit/);
    expect([modules(), steps()]).toEqual([[], [2, 0]]);
    await performUndo();
    expect(captureSnapshot()).toBe(before);
  });
});

describe('what changes nothing leaves no step and keeps redo', () => {
  for (const { name, prepare, run } of WITHOUT_EFFECT) {
    it(name, async () => {
      await addTwoModules();
      await prepare?.();
      await addComponent('aht10');
      await performUndo();
      const before = captureSnapshot();
      const depth = steps();
      expect(depth[1]).toBe(1);
      await run();
      expect(captureSnapshot()).toBe(before);
      expect(steps()).toEqual(depth);
    });
  }
});

describe('any order of steps', () => {
  /** mulberry32: the same numbers in every run. */
  function numbers(seed: number): (below: number) => number {
    let a = seed;
    return (below) => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % below;
    };
  }
  const MOVES: ReadonlyArray<(pick: (below: number) => number) => unknown> = [
    (pick) => addComponent(['bmp280', 'joystick-2axis', 'sg90-180', 'aht10'][pick(4)]),
    (pick) => { if (state.active.length) removeComponent(instanceId(pick(state.active.length))); },
    (pick) => { if (state.active.length) editModule(instanceId(pick(state.active.length)), (inst) => { inst.rotation = (inst.rotation + 90) % 360; }); },
    (pick) => setPowerRailMode(pick(2) ? 'rail' : 'smart'),
    (pick) => toggleDipSwitch(2 + pick(4)),
    (pick) => addCodeBlock(['timer', 'toggle', 'fsm'][pick(3)]),
    () => { if (state.codeBlocks.length) removeCodeBlock(blockId()); },
    (pick) => putCircuit(...['resistor', 'led'].slice(0, 1 + pick(2))),
    (pick) => switchProjectBoard(['kcomp-v2', 'esp32-s3-devkit'][pick(2)]),
    (pick) => { if (pick(4) === 0) resetToNewDesign(); },
    () => performUndo(),
    () => performUndo(),
    () => performRedo()
  ];
  for (let seed = 1; seed <= 20; seed++) {
    it(`60 random actions, then all undone and all redone (${seed})`, async () => {
      const pick = numbers(seed);
      const states = [captureSnapshot()];
      let at = 0;
      for (let i = 0; i < 60; i++) {
        const [undo, redo] = steps();
        await MOVES[pick(MOVES.length)](pick);
        const now = captureSnapshot();
        const [nextUndo, nextRedo] = steps();
        if (nextUndo === undo + 1 && nextRedo === 0 && (redo === 0 || now !== states[at + 1])) {
          states.splice(at + 1, Infinity, now);
          at++;
        } else {
          at += nextUndo - undo;
        }
        expect(now, `action ${i}`).toBe(states[at]);
        expect(projectStore.getDerived()).toEqual(derive());
      }
      while (canRedoProject()) { await performRedo(); expect(captureSnapshot()).toBe(states[++at]); }
      while (canUndoProject()) { await performUndo(); expect(captureSnapshot()).toBe(states[--at]); }
    });
  }
});

describe('names, charter and settings of the view', () => {
  const editTexts = (): void => {
    setProjectName('Station');
    editProposal((proposal) => { proposal.teamName = 'Team 1'; });
  };
  const texts = (): unknown[] => [state.projectName, state.proposal.teamName];
  const view = (): unknown[] => [state.wireMode, state.snapToGrid, state.codeHints];
  const editView = (): void => {
    setViewSetting('wireMode', 'curved');
    setViewSetting('snapToGrid', false);
    setViewSetting('codeHints', false);
  };

  it('changing them is no step', () => {
    editTexts();
    editView();
    expect(texts()).toEqual(['Station', 'Team 1']);
    expect(view()).toEqual(['curved', false, false]);
    expect(steps()).toEqual([0, 0]);
  });

  it('undo and redo of the design leave them alone', async () => {
    await addTwoModules();
    editTexts();
    editView();
    await performUndo();
    expect([modules(), texts(), view()]).toEqual([['bmp280'], ['Station', 'Team 1'], ['curved', false, false]]);
    await performUndo();
    setProjectName('Station 2');
    await performRedo();
    await performRedo();
    expect([modules(), texts()]).toEqual([['bmp280', 'joystick-2axis'], ['Station 2', 'Team 1']]);
  });

  for (const [name, replace] of [
    ['New design', () => resetToNewDesign()],
    ['a preset', () => loadPreset('env_station')],
    ['a file', () => openProject({ ...serializeProjectDocument(), name: 'From a file', proposal: undefined, nodes: [{ id: 'node_0', boardId: 'kcomp-v2' }] })]
  ] as const) {
    it(`${name}: undo brings the old ones back, also when the new design got a name since`, async () => {
      await addComponent('bmp280');
      editTexts();
      editView();
      await replace();
      const opened = texts();
      expect(opened).not.toEqual(['Station', 'Team 1']);
      expect(view()).toEqual(['curved', false, false]);
      setProjectName('Something else');
      await performUndo();
      expect([modules(), texts(), view()]).toEqual([['bmp280'], ['Station', 'Team 1'], ['curved', false, false]]);
      await performRedo();
      expect(texts()).toEqual(['Something else', '']);
    });
  }

  it('a new design without a name gets one, undo still brings back the nameless old one', async () => {
    await addComponent('bmp280');
    resetToNewDesign();
    setProjectName('Second');
    await performUndo();
    expect([modules(), state.projectName]).toEqual([['bmp280'], '']);
  });

  it('a file that changes the view gives the old view back with undo', async () => {
    await addComponent('bmp280');
    await openProject({ ...serializeProjectDocument(), uiPrefs: { wireMode: 'curved', snapToGrid: false, codeHints: false } });
    expect(view()).toEqual(['curved', false, false]);
    await performUndo();
    expect(view()).toEqual(['smart', true, true]);
  });
});

describe('saved and opened again it is the same project', () => {
  async function expectRoundTrip(): Promise<void> {
    const saved = serializeProjectDocument();
    resetToNewDesign();
    expect(await openProject(JSON.parse(JSON.stringify(saved)))).toBe(true);
    expect(serializeProjectDocument()).toEqual(saved);
  }

  for (const board of listBoards()) {
    for (const preset of getBoardPresets(board.id)) {
      it(`${board.id}: ${preset.id}`, async () => {
        await loadPreset(preset.id);
        expect(state.boardId).toBe(board.id);
        await expectRoundTrip();
      });
    }
  }

  it('with circuit, battery, Shield, wire paths, blocks, charter and a second node', async () => {
    await addTwoModules();
    await addComponent('sg90-180');
    setPowerRailMode('rail');
    addCodeBlock('fsm');
    changeProject((p) => {
      const board = getActiveBoard();
      const doc = circuitOf('battery:8xAA', 'resistor');
      p.circuit = connectToJack(doc, board, doc.parts[0].id);
      p.active[0].wireWaypoints = { VCC: [{ x: 300, y: 200 }, { x: 300, y: 260 }] };
      p.active[1].customPos = { x: 36, y: 48, w: 278, h: 150 };
      p.active[1].rotation = 90;
      p.projectName = 'All of it';
      p.proposal = { ...p.proposal, teamName: 'Team 1' };
    });
    new ShieldSessionStore().hydrateForBoard(getActiveBoard());
    projectStore.addNode('esp32-s3-devkit', 'node_aux');
    projectStore.addLink({ id: 'link_1', fromNodeId: 'node_0', toNodeId: 'node_aux', bus: 'uart' });
    await expectRoundTrip();
    expect(design().map((n) => n.id)).toEqual(['node_0', 'node_aux']);
  });
});

describe('the Shield', () => {
  /** A Shield with one resistor of the circuit on it. */
  function openShield(): { store: ShieldSessionStore; partId: string } {
    putCircuit('resistor');
    const store = new ShieldSessionStore();
    store.hydrateForBoard(getActiveBoard());
    return { store, partId: store.doc!.parts.find((p) => p.sourceCircuitPartId)!.id };
  }

  it('its undo and redo take the circuit along: package, value and name', () => {
    const { store, partId } = openShield();
    const footprint = store.doc!.parts.find((p) => p.id === partId)!.footprintId;
    const other = ['R_0805', 'R_1206'].find((f) => f !== footprint)!;
    for (const change of [
      () => store.changePartPackage(partId, other),
      () => store.updatePartMeta(partId, { valueLabel: '4k7', refDes: 'R9' })
    ]) {
      const before = JSON.stringify([state.circuit, state.shield]);
      change();
      const after = JSON.stringify([state.circuit, state.shield]);
      expect(after).not.toBe(before);
      store.undo();
      expect(JSON.stringify([state.circuit, state.shield])).toBe(before);
      store.redo();
      expect(JSON.stringify([state.circuit, state.shield])).toBe(after);
    }
  });

  it('drawn again without a change it changes nothing, so drawing never leads to more drawing', async () => {
    await addTwoModules();
    const { store } = openShield();
    const before = captureSnapshot();
    const changes: unknown[] = [];
    appBus.on('project:changed', (change) => changes.push(change));
    for (let i = 0; i < 3; i++) store.hydrateForBoard(getActiveBoard());
    expect(changes).toEqual([]);
    expect(captureSnapshot()).toBe(before);
  });

  it('has its own steps, the project gets none', () => {
    const { store, partId } = openShield();
    const depth = steps();
    store.changePartPackage(partId, 'R_1206');
    store.undo();
    expect(steps()).toEqual(depth);
  });
});

describe('it holds the design and nothing the UI remembers', () => {
  /**
   * Another value for each field. What is not saved belongs to the UI: into `store/ui-session.ts` when several files share it,
   * otherwise into the file that needs it.
   */
  const OTHER: Omit<ProjectState, 'nextInst' | 'nextBlockInst'> = {
    boardId: 'kcomp-v2',
    codeProfile: 'micropython-esp32',
    carrierEnabled: false,
    powerRailMode: 'rail',
    onboard: { onboard_wifi: true },
    onboardVariants: { onboard_oled: 'paged' },
    active: [{ instanceId: 'x_1', compId: 'bmp280', i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 }],
    codeBlocks: [{ blockId: 'b_1', type: 'toggle', config: {} }],
    circuit: createEmptyCircuit('esp32-s3-devkit'),
    shield: createShieldFromBoard(BOARDS['esp32-s3-devkit']),
    projectName: 'Other',
    proposal: { ...createEmptyProposal(), teamName: 'Team Alpha' },
    wireMode: 'curved',
    snapToGrid: false,
    codeHints: false
  };

  it('every field is saved with the project, except the two that count modules and technique blocks', () => {
    expect(Object.keys(state).sort()).toEqual([...Object.keys(OTHER), 'nextInst', 'nextBlockInst'].sort());
    for (const [field, value] of Object.entries(OTHER)) {
      startProject(field === 'onboardVariants' ? 'kcomp-v2' : 'esp32-s3-devkit');
      const before = captureSnapshot();
      if (field === 'boardId') setActiveBoard(OTHER.boardId);
      Object.assign(writable, { [field]: value });
      expect(captureSnapshot(), field).not.toBe(before);
    }
  });
});

describe('nobody else can write to it', () => {
  /** Never runs. `tsc` fails as soon as one of these lines compiles. */
  function writePastTheActions(): void {
    // @ts-expect-error a field of the project
    state.projectName = 'x';
    // @ts-expect-error the list of the modules
    state.active.push(state.active[0]);
    // @ts-expect-error a module
    state.active[0].rotation = 90;
    // @ts-expect-error a pin of a module
    state.active[0].pinMap.VCC = null;
    // @ts-expect-error a part of the board
    state.onboard.onboard_led = true;
  }

  it('the types say so', () => expect(writePastTheActions).toBeTypeOf('function'));
});
