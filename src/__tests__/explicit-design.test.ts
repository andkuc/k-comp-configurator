// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C3: calculations, planning and sketch take the design they are given. They neither look at the project in the store nor
// change what they get, and a pin is chosen by one rule, whether a module is new or a pin lost its place later.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOARDS, boardOf, boardSupportsExternalModules, carrierOf, getBoardGeometry, getBoardPresets, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { allocateBreadboardRails } from '../core/breadboard';
import { allocateCarrierBreadboardConnections } from '../core/carrier-breadboard';
import { getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString } from '../core/codegen';
import { deriveWorkspace } from '../core/derive-workspace';
import { applyPlannedInstance, autoConnectPendingPins, moduleSupports3v3, pickModulePin, planComponentInstance } from '../core/hardware';
import { boardToMaster, buildCurvedFeederPath, buildCurvedWirePath, routeSmartWires } from '../core/routing';
import { setLocale, setLocaleAsync } from '../i18n';
import { projectStore } from '../store';
import { loadPreset } from '../store/project';
import type { BoardSetup, Design, EditableDesign, ProjectState } from '../types';
import { emptyDesign } from './helpers/design';
import { state, useBoard } from './helpers/project-state';
import { resetArchEnv } from './helpers/test-env';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) Object.values(Object.freeze(value)).forEach(deepFreeze);
  return value;
}

/** Everything the app works out from a design, as text. */
function allResultsOf(design: ProjectState): string {
  const derived = deriveWorkspace(design);
  const sketches = getSupportedProfiles(derived.board).map((p) => buildSketchString({ ...design, codeProfile: p.id }, derived));
  const plans = CATALOG.components.map((def) => planComponentInstance(design, def.id));
  return JSON.stringify({ derived, sketches, plans });
}

describe('#54 a design is all the input there is', () => {
  const designs: { name: string; design: ProjectState }[] = [];
  beforeAll(async () => {
    for (const { id } of listBoards()) {
      for (const preset of getBoardPresets(id)) {
        resetArchEnv(id);
        await loadPreset(preset.id);
        designs.push({ name: `${id}: ${preset.id}`, design: deepFreeze(structuredClone(state)) });
      }
    }
  });
  afterAll(() => {
    setLocale('en');
    projectStore.reset();
  });

  // The names of the parts of a board, of its DIP switches and of its blocked pins are translated per board
  it.each(['en', 'de', 'sq'])('%s: results are the same while the app shows another design on another board', async (locale) => {
    await setLocaleAsync(locale);
    expect(designs.length).toBeGreaterThan(5);
    for (const { name, design } of designs) {
      Object.assign(state, structuredClone(design));
      useBoard(design.boardId);
      const results = allResultsOf(design);
      useBoard(Object.keys(BOARDS).find((id) => id !== design.boardId)!);
      Object.assign(state, { active: [], onboard: {}, codeBlocks: [], circuit: null, shield: null });
      expect(allResultsOf(design), name).toBe(results);
    }
  });
});

describe('#54 wires and breadboards come from the board and the carrier they are given', () => {
  /** Two wires from every pin of the board, so that shared pins get a rail, drawn in both ways. */
  function drawingOf(setup: BoardSetup): string {
    const board = boardOf(setup);
    const wires = Object.entries(board.pins).flatMap(([bpId, pin], i) => [0, 1].map((n) => {
      const x = n ? 20 : 1100;
      const y = 40 + (i % 8) * 70;
      return {
        bpId, p: { id: `p${i}`, color: '#fff' }, net: { id: bpId }, box: { inst: { instanceId: `card${n}_${i % 8}` }, x, y, w: 120, h: 60 },
        rb: { minX: x, minY: y, maxX: x + 120, maxY: y + 60 }, start: { x: x + (n ? 120 : 0), y: y + 10 }, end: boardToMaster(setup, pin.x, pin.y)
      };
    }));
    const rails = allocateBreadboardRails(setup, wires);
    const { activeRailIds, ...carrier } = allocateCarrierBreadboardConnections(setup, wires);
    const curved = wires.map((w, i) => buildCurvedWirePath(setup, { ...w.box, _curBpId: w.bpId }, w.start, w.end, i % 11, 0));
    const feeders = rails.map((rail, i) => buildCurvedFeederPath(setup, rail, i));
    routeSmartWires(setup, wires, rails);
    const all = [getBoardGeometry(setup), wires, rails, feeders, carrier, [...activeRailIds], curved];
    return JSON.stringify(all, (key, value) => (key === 'branches' ? value.length : value)); // a rail and its wires know each other
  }

  it('in any order, whatever was drawn before', () => {
    const setups = listBoards().flatMap(({ id }) => [true, false].map((carrierEnabled): BoardSetup => Object.freeze({ boardId: id, carrierEnabled })));
    const drawings = setups.map(drawingOf);
    expect([...setups].reverse().map(drawingOf).reverse()).toEqual(drawings);
    // Every board has a drawing of its own, and one more on its carrier
    expect(new Set(drawings).size).toBe(listBoards().length + setups.filter((s) => carrierOf(s)).length);
  });
});

describe('#54 one rule for the pin a module gets when nobody chooses', () => {
  type RailMode = Design['powerRailMode'];
  const CASES = listBoards().filter(boardSupportsExternalModules).flatMap((b): [string, RailMode][] => [[b.id, 'smart'], [b.id, 'rail']]);

  /** The design with this module on it, or null when the board cannot take it. */
  function withModule(boardId: string, powerRailMode: RailMode, compId: string): (EditableDesign & { nextInst: number }) | null {
    const design = { ...emptyDesign(boardId, { powerRailMode }), active: [], onboard: {}, onboardVariants: {}, codeBlocks: [], nextInst: 1 };
    const plan = planComponentInstance(design, compId);
    if (plan.blockedReason) return null;
    applyPlannedInstance(design, plan);
    return design;
  }

  it.each(CASES)('%s, %s: a pin that lost its place comes back to where a new module has it', (boardId, mode) => {
    let checked = 0;
    for (const def of CATALOG.components) {
      const planned = withModule(boardId, mode, def.id)?.active[0];
      if (!planned) continue;
      for (const spec of def.pins) {
        if (!spec.selectable || !planned.pinMap[spec.id]) continue;
        const design = withModule(boardId, mode, def.id)!;
        const [inst] = design.active;
        inst.pinMap[spec.id] = null;
        delete inst.attachments?.[spec.id];
        autoConnectPendingPins(design);
        expect([inst.pinMap, inst.attachments], `${def.id}:${spec.id}`).toEqual([planned.pinMap, planned.attachments]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it.each(['esp32-s3-devkit', 'kcomp-v2'])('%s: two GND wires of one module do not share a pin while another is free', (boardId) => {
    const { P5_GND: bus, P4_SEL: select } = withModule(boardId, 'smart', 'sps30')!.active[0].pinMap;
    expect([bus, select].every(Boolean)).toBe(true);
    expect(select).not.toBe(bus);
  });

  // What is right for a role says the board, never the module: PWR_5V is a pin of one board only
  const CAPS: Readonly<Record<string, string>> = { GND: 'GND', POWER_5V: '5V', POWER_3V3: '3V3', RESET: 'RESET' };

  it.each(CASES)('%s, %s: a supply pin goes to a pin of the board that has this supply, or stays open (#224)', (boardId, mode) => {
    const { pins, electrical } = boardOf({ boardId });
    let wired = 0;
    for (const def of CATALOG.components) {
      const inst = withModule(boardId, mode, def.id)?.active[0];
      for (const spec of def.pins) {
        const pinId = inst?.pinMap[spec.id];
        if (!pinId) continue;
        expect(Object.keys(pins), `${def.id}:${spec.id}`).toContain(pinId);
        const wanted = CAPS[spec.role ?? ''];
        if (!wanted) continue;
        const suits = wanted === '5V' && electrical.logicVoltage < 5 && moduleSupports3v3(def) ? '3V3' : wanted;
        expect(pins[pinId].caps, `${def.id}:${spec.id} on ${pinId}`).toContain(suits);
        wired++;
      }
    }
    expect(wired).toBeGreaterThan(20);
  });

  it('a board without 5 V has no pin for a module that needs it, whichever module asks (#224)', () => {
    const design = emptyDesign('tinyarcbuddy');
    const { pins, electrical } = boardOf(design);
    expect(Object.values(pins).filter((pin) => pin.caps.includes('5V'))).toEqual([]);
    const need5v = CATALOG.components.filter((def) => electrical.logicVoltage >= 5 || !moduleSupports3v3(def))
      .flatMap((def) => def.pins.filter((spec) => spec.role === 'POWER_5V').map((spec) => ({ def, spec })));
    expect(need5v.length).toBeGreaterThan(10);
    expect(need5v.filter((request) => pickModulePin(design, request)).map(({ def }) => def.id)).toEqual([]);
  });

  it('without a free pin nothing is written', () => {
    const design = withModule('kcomp-v2', 'smart', 'ds18b20')!;
    for (const { id } of CATALOG.components) {
      const plan = planComponentInstance(design, id);
      if (!plan.blockedReason) applyPlannedInstance(design, plan);
    }
    expect(deriveWorkspace(design).pendingPins.length, 'the board is full').toBeGreaterThan(0);
    expect(autoConnectPendingPins(deepFreeze(design))).toEqual([]);
  });
});

describe('#54 one answer to whether a part of the board is on', () => {
  const isOn = (design: Design, onboardId: string): boolean => deriveWorkspace(design).onboardStates[onboardId].isOn;

  it.each(Object.keys(BOARDS))('%s: on when switched on, off while a module has its pin', (boardId) => {
    const board = boardOf({ boardId });
    for (const ob of board.onboardPeripherals) {
      const onboard = { [ob.id]: true };
      const pin = ob.pins?.find((p) => !p.hardwired)?.pinId;
      if (!pin || board.pins[pin]?.shared || ob.isWirelessSlot) continue;
      expect(isOn(emptyDesign(boardId, { onboard }), ob.id), ob.id).toBe(true);
      expect(isOn(emptyDesign(boardId), ob.id), ob.id).toBe(false);
      const active = [{ instanceId: 'inst_1', compId: 'ds18b20', i2cHeader: null, pinMap: { DQ: pin }, customPos: null, rotation: 0 }];
      const blocked = deriveWorkspace(emptyDesign(boardId, { onboard, active })).onboardStates[ob.id];
      expect([blocked.isOn, blocked.isBlocked, blocked.blockReason !== ''], `${ob.id} with ${pin}`).toEqual([false, true, true]);
    }
  });
});
