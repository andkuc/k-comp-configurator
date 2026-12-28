// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #197: Pin list, pin info, numbers of free pins, rings on the board, module info and project charter name the circuit
// parts on a pin. The real canvas and inspector in jsdom; what a pin is taken by for DIP switches and conflicts stays.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { addDiscretePart, assignPartPinNet, createEmptyCircuit, insertBatteryDivider } from '../core/circuit';
import { computeCriticalWarnings, getExternalPinClaims, getPinOccupancy } from '../core/hardware';
import { setLocale } from '../i18n/index';
import { appBus, deriveWorkspace, settingsStore } from '../store';
import { addComponent, reassignComponentPin } from '../store/project';
import type { ActiveComponentInstance, BoardProfile } from '../types';
import { openProjectCharter } from '../ui/charter';
import { renderActiveComponentsInspector } from '../ui/inspector';
import { buildAllBoardPinsHtml, showPins, showWiringTab } from '../ui/inspector/wiring-panel';
import { openComponentInfo } from '../ui/modals/component-info';
import { updateBoardSvgState } from '../ui/workbench/board-layer';
import { bindBoardPinInfo } from '../ui/workbench/pin-info';
import { getBoardPicture } from '../ui/workbench/shared';
import { createCanvasEnv, DESKTOP, type CanvasEnv } from './helpers/canvas-env';
import { state } from './helpers/project-state';
import { canvasSelection } from '../store/canvas-selection';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];

let env: CanvasEnv;
beforeAll(() => { env = createCanvasEnv(); });
afterAll(() => {
  env.release();
  env.restoreWindow();
  document.body.innerHTML = '';
});

beforeEach(() => {
  setLocale('en');
  settingsStore.applyPreset('professional');
  env.reset(() => renderActiveComponentsInspector(deriveWorkspace().dipStates));
  env.setViewport(DESKTOP);
  state.onboard = {};
  canvasSelection.set(null);
  showPins('all');
  showWiringTab('pins');
});
afterEach(() => {
  showPins('all');
  showWiringTab('modules');
  env.release();
});

function useBoard(board: BoardProfile): void {
  setActiveBoard(board.id);
  state.boardId = board.id;
}

/** A part with its first leg on this pin; returns its name. */
function wire(partDefId: string, leg: string, boardPinId: string): { id: string; refDes: string } {
  const board = BOARDS[state.boardId];
  const added = addDiscretePart(state.circuit ?? createEmptyCircuit(board.id), partDefId, {});
  state.circuit = assignPartPinNet(added.doc, board, added.part.id, leg, { kind: 'board-pin', boardPinId });
  return added.part;
}

async function moduleOn(pin: string): Promise<ActiveComponentInstance> {
  await addComponent('ds18b20');
  const inst = state.active[state.active.length - 1];
  expect(reassignComponentPin(inst.instanceId, 'DQ', pin)).toBe(true);
  return inst;
}

const show = (): void => appBus.emit('workspace:recompute');
const el = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const rows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#activeComponentsList .bp-row')];
const row = (name: string): HTMLElement | undefined => rows().find((r) => r.querySelector('.bp-name')!.textContent!.replace('~', '') === name);
const who = (name: string): string => row(name)!.querySelector('.bp-right')!.textContent!.trim();
/** Numbers of free pins: tab, head of the list, digital group, analog group. */
const numbers = (): number[] => {
  const text = (sel: string): number => parseInt(el(sel).textContent!, 10);
  const group = (id: string): number => text(`[data-pin-group="${id}"] .pin-group-free`);
  return [text('.wsub-pill.is-free'), text('.section-mini-head span:last-child'), group('digital'), group('analog')];
};
/** What the pin says when the mouse is over it. */
function pinInfo(pinId: string): string {
  const hit = document.createElement('div');
  bindBoardPinInfo(hit, pinId);
  let html = '';
  const off = appBus.on('tooltip:showCustom', (tip) => { html = tip.html; });
  hit.dispatchEvent(new MouseEvent('pointerenter'));
  off();
  return html;
}

describe.each([['kcomp-v2', KCOMP, 'D5', 'A3', 'D1 (LED)'], ['esp32-s3-devkit', ESP32, 'GPIO15', 'GPIO5', 'D1']] as const)('#197 a circuit part on a pin of %s', (_, board, digital, analog, ledName) => {
  beforeEach(() => useBoard(board));

  it('stands in the list with its name, and every number of free pins counts it', () => {
    show();
    const before = numbers();
    expect(row(digital)!.classList).toContain('is-free');

    wire('led', 'A', digital);
    wire('resistor', '1', analog);
    show();

    // An LED is called D1. On a board with a pin D1 the name also says that it is an LED.
    expect([who(digital), who(analog)]).toEqual([ledName, 'R1']);
    expect(row(digital)!.classList).not.toContain('is-free');
    expect(numbers()).toEqual([before[0] - 2, before[1] - 2, before[2] - 1, before[3] - 1]);
  });

  it('is found under "Used" and not under "Free"', () => {
    wire('led', 'A', digital);
    showPins('free');
    expect(row(digital)).toBeUndefined();
    showPins('used');
    expect(who(digital)).toBe(ledName);
  });

  it('a module on the same pin comes first, then the part; the free pins do not change', async () => {
    const inst = await moduleOn(digital);
    show();
    const before = numbers();
    expect(who(digital)).not.toContain('R1');
    wire('resistor', '1', digital);
    show();
    expect(who(digital)).toMatch(/\(DQ\) · R1$/);
    expect(row(digital)!.querySelector('.bp-status-parts')!.textContent, 'not cut off with a long module name').toBe('· R1');
    expect(numbers()).toEqual(before);
    expect(row(digital)!.dataset.focusPin).toBe(inst.instanceId);
  });

  it('the info of the pin names it, too', async () => {
    expect(pinInfo(digital)).toContain('Free');
    wire('led', 'A', digital);
    wire('resistor', '1', digital);
    expect(pinInfo(digital)).toContain(`${ledName}, R1`);
    expect(pinInfo(digital)).not.toContain('Free');
    await moduleOn(digital);
    expect(pinInfo(digital)).toMatch(/\(DQ\)<br>.*, R1 \(circuit\)/);
  });

  it('a click selects the part and leaves the modules as they are', () => {
    const led = wire('led', 'A', digital);
    show();
    const asked: unknown[] = [];
    const off = appBus.on('target:flash', (target) => { asked.push(target); });
    row(digital)!.click();
    off();
    expect(asked).toEqual([{ circuitPartId: led.id }]);
    expect(canvasSelection.moduleId()).toBeNull();
  });

  it('module info and project charter do not call the pin free', async () => {
    const chip = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('#infoModalBody .info-pin-chip')].find((c) => c.title.replace('~', '').startsWith(`${digital} `))!;
    const cell = (): string => [...document.querySelectorAll('.charter-pin-table .ch-pin-id')].find((c) => c.textContent === digital)?.nextElementSibling?.textContent ?? '';
    openComponentInfo('ds18b20');
    await Promise.resolve();
    if (!chip()) await new Promise((r) => { setTimeout(r, 50); });
    expect(chip().className).toContain('is-free');

    wire('led', 'A', digital);
    openComponentInfo('ds18b20');
    expect(chip().className).toContain('is-used');
    expect(chip().title).toContain(ledName);
    openProjectCharter();
    expect(cell()).toBe(ledName);
  });

  it('no conflict and no other claim comes from it, so the wire of a module can still be dragged there', async () => {
    const claims = Object.keys(getExternalPinClaims());
    wire('resistor', '1', digital);
    expect(Object.keys(getExternalPinClaims())).toEqual(claims);
    const warnings = computeCriticalWarnings().length;
    const inst = await moduleOn(digital);
    expect(inst.pinMap.DQ).toBe(digital);
    expect(computeCriticalWarnings()).toHaveLength(warnings);
  });
});

describe('#197 special pins', () => {
  it('pull-ups on the I2C bus are named, and the bus stays open for modules', () => {
    for (const [board, sda] of [[KCOMP, 'A4'], [ESP32, 'GPIO8']] as const) {
      useBoard(board);
      state.circuit = null;
      show();
      const before = numbers();
      wire('resistor', '1', sda);
      show();
      expect(who(sda), sda).toBe('I²C Bus (Free) · R1');
      expect(numbers(), sda).toEqual(before);
      expect(pinInfo(sda), sda).toMatch(/Free.*R1/);
    }
  });

  it('the green ring for a free pin goes away, the cross of an onboard part stays', () => {
    useBoard(KCOMP);
    const drawn = (): { rings: number; marks: number } => {
      updateBoardSvgState(deriveWorkspace().dipStates);
      const layer = getBoardPicture()!.querySelector('#kcomp-pin-highlights')!;
      return { rings: layer.querySelectorAll('circle[stroke="#22c55e"]').length, marks: layer.querySelectorAll('path').length };
    };
    const before = drawn();
    wire('led', 'A', 'D5');
    expect(drawn()).toEqual({ rings: before.rings - 1, marks: before.marks });
  });

  it('a part next to something onboard: both names, and the button that frees the pin stays', () => {
    useBoard(KCOMP);
    const onboard = KCOMP.onboardPeripherals.find((o) => o.pins?.some((p) => p.dip && !p.hardwired && /^D/.test(p.pinId)))!;
    const pin = onboard.pins!.find((p) => p.dip && /^D/.test(p.pinId))!.pinId;
    state.onboard[onboard.id] = true;
    wire('resistor', '1', pin);
    show();
    expect(who(pin)).toMatch(/\(S1-\d\) · R1/);
    expect(row(pin)!.querySelector('[data-free-ob]')).not.toBeNull();
  });

  it('a measured battery: a click on its pin selects the battery and does not fade the modules', () => {
    useBoard(KCOMP);
    const added = addDiscretePart(createEmptyCircuit(KCOMP.id), 'battery', { params: { cellType: 'AA', cells: 8 } });
    const plus = assignPartPinNet(added.doc, KCOMP, added.part.id, '+', { kind: 'board-pin', boardPinId: 'PWR_VIN' });
    const doc = assignPartPinNet(plus, KCOMP, added.part.id, '-', { kind: 'board-pin', boardPinId: 'PWR_GND1' });
    state.circuit = insertBatteryDivider(doc, KCOMP, added.part.id, 'A3');
    show();
    expect(who('A3')).toBe('BT1 (A3) · R1, R2, C1');
    expect(getPinOccupancy()('A3').partId).toBe(added.part.id);
    row('A3')!.click();
    expect(canvasSelection.moduleId()).toBeNull();
  });

  it('the list is the same without a circuit', () => {
    useBoard(KCOMP);
    state.circuit = null;
    const before = buildAllBoardPinsHtml([]);
    state.circuit = createEmptyCircuit(KCOMP.id);
    expect(buildAllBoardPinsHtml([])).toBe(before);
  });
});
