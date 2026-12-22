// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #69 Click-to-Place step 1: planComponentInstance() is pure, addComponent() = plan + commit with unchanged results.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { state, getActiveOnboardDefs } from '../core/state';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { uiSessionStore } from '../store/ui-session';
import { initI18n } from '../i18n';
import {
  addComponent,
  commitPlannedInstance,
  planComponentInstance,
  setPowerRailMode,
  type ComponentInstancePlan,
  type PlannedComponentInstance
} from '../core/hardware';

function resetWorkbench(boardId: string): void {
  initI18n();
  setActiveBoard(boardId);
  state.boardId = boardId;
  state.codeProfile = 'board-driver-cpp';
  state.catalog = CATALOG;
  state.active = [];
  state.placedEntries = [];
  state.breadboardRails = [];
  state.codeBlocks = [];
  state.powerRailMode = 'smart';
  state.focusedId = null;
  state.nextInst = 1;
  state.onboardVariants = {};
  state.onboard = {};
  state.shield = null;
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.onboard.onboard_wireless = false;
  // Stub SVG cache so addComponent() runs fully offline in jsdom
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
  projectStore.reset();
}

function snapshotDesign(): string {
  return JSON.stringify({
    active: state.active,
    nextInst: state.nextInst,
    focusedId: state.focusedId,
    powerRailMode: state.powerRailMode,
    needsMobileFit: uiSessionStore.get().needsMobileFit
  });
}

function expectPlanned(plan: ComponentInstancePlan): PlannedComponentInstance {
  if (plan.blockedReason) throw new Error(`unexpected block: ${plan.blockedReason}`);
  return plan;
}

/** Plans `compId`, proves the design and the bus stayed untouched, then adds it and proves the result equals the plan. */
async function planThenAdd(compId: string, opts: Parameters<typeof addComponent>[1] = {}): Promise<PlannedComponentInstance> {
  const before = snapshotDesign();
  const activeRef = state.active;
  const instanceRefs = [...state.active];
  const emit = vi.spyOn(appBus, 'emit');
  const plan = expectPlanned(planComponentInstance(state, compId, opts));
  expect(emit).not.toHaveBeenCalled();
  emit.mockRestore();
  expect(snapshotDesign()).toBe(before);
  expect(state.active).toBe(activeRef);
  state.active.forEach((inst, i) => expect(inst).toBe(instanceRefs[i]));

  await addComponent(compId, { ...opts, skipUndo: true });
  const added = state.active[state.active.length - 1];
  expect(added).toEqual(plan.draft);
  expect(state.focusedId).toBe(plan.draft.instanceId);
  for (const r of plan.relocations) {
    expect(state.active.find((a) => a.instanceId === r.instanceId)?.pinMap[r.compPinId]).toBe(r.to);
  }
  return plan;
}

describe('#69 planComponentInstance() — pure planning', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('K-Comp V2', () => {
    beforeEach(() => resetWorkbench('kcomp-v2'));

    it('plans I2C headers, the alternative address and borrowed-pin relocations exactly as addComponent() applies them', async () => {
      const bmi = await planThenAdd('bmi160', { i2cHeader: 'H2' });
      expect(bmi.draft.i2cHeader).toBe('H2');
      expect(bmi.draft.pinMap).toEqual({ VIN: 'H2_VCC', GND: 'H2_GND', SCL: 'H2_SCL', SDA: 'H2_SDA' });

      const bmp = await planThenAdd('bmp280', { i2cAddrOverride: '0x77' });
      expect(bmp.draft.i2cHeader).toBe('H1');
      expect(bmp.draft.i2cAddrOverride).toBe('0x77');
      expect(bmp.draft.pinMap.SDO).toBe('PWR_5V');

      const servo = await planThenAdd('sg90-180', { pinOverrides: { PWM: 'D6' } });
      // The servo borrows the free H3 header's VCC for 5V …
      expect(servo.draft.pinMap).toEqual({ PWM: 'D6', '5V': 'H3_VCC', GND: 'PWR_GND1' });

      // … which the next I2C module claims back: planned as a relocation, applied only on commit.
      const tof = await planThenAdd('vl53l1x');
      expect(tof.draft.i2cHeader).toBe('H3');
      expect(tof.relocations).toEqual([{ instanceId: 'inst_3', compPinId: '5V', from: 'H3_VCC', to: 'PWR_5V' }]);
      expect(state.active.find((a) => a.instanceId === 'inst_3')?.pinMap['5V']).toBe('PWR_5V');
      expect(state.nextInst).toBe(5);
    });

    it('keeps power pins and rail attachments in breadboard rail mode', async () => {
      setPowerRailMode('rail', { skipUndo: true, silent: true });
      const servo = await planThenAdd('sg90-180');
      expect(servo.draft.pinMap).toEqual({ PWM: 'D9', '5V': 'PWR_5V', GND: 'PWR_GND1' });
      expect(servo.draft.attachments).toEqual({
        '5V': { kind: 'board-breadboard', forceRail: true },
        GND: { kind: 'board-breadboard', forceRail: true }
      });
    });

    it('reports a required pin without a free board pin as unassigned (pinMap null, toast unchanged)', async () => {
      state.onboard.onboard_start = true;
      state.onboard.onboard_pot = true;
      state.onboard.onboard_joystick = true;
      await planThenAdd('ir-rx', { pinOverrides: { OUT: 'D2' } });
      await planThenAdd('soil-moisture', { pinOverrides: { AOUT: 'A3' } });

      const toasts: string[] = [];
      vi.spyOn(appBus, 'emit').mockImplementation(((name: string, payload: { msg?: string }) => {
        if (name === 'ui:toast' && payload?.msg) toasts.push(payload.msg);
      }) as never);
      const plan = expectPlanned(planComponentInstance(state, 'mq2'));
      expect(plan.unassignedPins.map((p) => p.id)).toEqual(['AO']);
      expect(plan.draft.pinMap).toEqual({ VCC: 'H3_VCC', GND: 'TOP_GND', AO: null });
      expect(toasts).toEqual([]);

      await addComponent('mq2', { skipUndo: true });
      expect(state.active[2]).toEqual(plan.draft);
      expect(toasts).toHaveLength(1);
      expect(toasts[0]).toContain('AO (ANALOG)');
    });

    it('applies a free position and rotation on commit and takes one undo snapshot', () => {
      const plan = expectPlanned(planComponentInstance(state, 'sg90-180'));
      const emitted: string[] = [];
      vi.spyOn(appBus, 'emit').mockImplementation(((name: string) => { emitted.push(name); }) as never);
      const inst = commitPlannedInstance(plan, { customPos: { x: 120, y: 48 }, rotation: 90 });
      expect(emitted).toEqual(['history:push']);
      expect(inst.instanceId).toBe('inst_1');
      expect(inst.customPos).toEqual({ x: 120, y: 48 });
      expect(inst.rotation).toBe(90);
      expect(inst.pinMap).toEqual(plan.draft.pinMap);
      expect(inst.pinMap).not.toBe(plan.draft.pinMap);
      expect(plan.draft.customPos).toBeNull();
      expect(state.nextInst).toBe(2);
      expect(state.focusedId).toBe('inst_1');
    });

    it('returns a block reason instead of toasting', () => {
      const emit = vi.spyOn(appBus, 'emit');
      expect(planComponentInstance(state, 'no-such-module').blockedReason).toBe('unknown-component');
      state.active.push({ instanceId: 'inst_9', compId: 'aht10', i2cHeader: 'H1', pinMap: {}, attachments: {}, customPos: null, rotation: 0 });
      const blocked = planComponentInstance(state, 'aht10');
      expect(blocked.blockedReason).toBe('max-per-design');
      expect(blocked.draft).toBeNull();
      expect(emit).not.toHaveBeenCalled();
    });
  });

  describe('ESP32-S3 (3.3 V logic)', () => {
    beforeEach(() => resetWorkbench('esp32-s3-devkit'));

    it('auto-selects the free alternative I2C address and wires its config pin to 3V3', async () => {
      const first = await planThenAdd('bmp280');
      expect(first.draft.i2cAddrOverride).toBeNull();
      expect(first.draft.pinMap).toEqual({ VCC: '3V3_L1', GND: 'GND_L1', SCL: 'GPIO9', SDA: 'GPIO8' });

      const second = await planThenAdd('bmp280');
      expect(second.draft.i2cHeader).toBe('I2C0');
      expect(second.draft.i2cAddrOverride).toBe('0x77');
      expect(second.draft.pinMap).toEqual({ VCC: '3V3_L2', GND: 'GND_R1', SCL: 'GPIO9', SDA: 'GPIO8', SDO: '3V3_L2' });
    });
  });
});
