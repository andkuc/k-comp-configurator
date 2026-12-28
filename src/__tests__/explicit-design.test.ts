// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C3: calculations, planning and sketch take the design they are given. They neither look at the project in the store nor
// change what they get, and a pin is chosen by one rule, whether a module is new or a pin lost its place later.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOARDS, boardOf, getBoardPresets, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString } from '../core/codegen';
import { deriveWorkspace } from '../core/derive-workspace';
import { applyPlannedInstance, autoConnectPendingPins, planComponentInstance } from '../core/hardware';
import { projectStore } from '../store';
import { loadPreset } from '../store/project';
import type { Design, EditableDesign, ProjectState } from '../types';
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
  const designs: { name: string; design: ProjectState; results: string }[] = [];
  beforeAll(async () => {
    for (const { id } of listBoards()) {
      for (const preset of getBoardPresets(id)) {
        resetArchEnv(id);
        await loadPreset(preset.id);
        const design = deepFreeze(structuredClone(state));
        designs.push({ name: `${id}: ${preset.id}`, design, results: allResultsOf(design) });
      }
    }
  });
  afterAll(() => { projectStore.reset(); });

  it('results are the same while the app shows another design on another board', () => {
    expect(designs.length).toBeGreaterThan(5);
    for (const { name, design, results } of designs) {
      useBoard(Object.keys(BOARDS).find((id) => id !== design.boardId)!);
      Object.assign(state, { active: [], onboard: {}, codeBlocks: [], circuit: null, shield: null });
      expect(allResultsOf(design), name).toBe(results);
    }
  });
});

describe('#54 one rule for the pin a module gets when nobody chooses', () => {
  type RailMode = Design['powerRailMode'];
  const CASES = listBoards().flatMap((b): [string, RailMode][] => [[b.id, 'smart'], [b.id, 'rail']]);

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

  it('without a free pin nothing is written', () => {
    const design = withModule('tinyarcbuddy', 'smart', 'ds18b20')!;
    for (let i = 0; i < 60 && !deriveWorkspace(design).pendingPins.length; i++) {
      const plan = planComponentInstance(design, 'led-single');
      if (plan.blockedReason) break;
      applyPlannedInstance(design, plan);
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
