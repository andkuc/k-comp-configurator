// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #194 A battery for servos and motors on the canvas: the button in the module card and in the warning, wires in both
// directions, the card of the battery in three languages, and undo. The real canvas and inspector in jsdom.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveBoard, setActiveBoard } from '../boards';
import { addDiscretePart, connectToJack, createEmptyCircuit } from '../core/circuit';
import { addComponent, computeSupplies, computeUsbCurrent, getCompDef, getPendingPins } from '../core/hardware';
import { restoreSnapshot } from '../core/persistence';
import { boardToMaster } from '../core/routing';
import { state } from '../core/state';
import { setLocale, setLocaleAsync, t } from '../i18n/index';
import { appBus, deriveWorkspace, settingsStore } from '../store';
import type { ActiveComponentInstance, CircuitPartInstance } from '../types';
import { giveOwnSupply, syncHardwareCircuitUi, takeOffSupply } from '../ui/circuit-bridge';
import { renderActiveComponentsInspector, renderWarnings } from '../ui/inspector';
import { openComponentInfo } from '../ui/modals/component-info';
import { getModuleLinkHost, listModulePins } from '../ui/workbench/wires/module-links';
import { createCanvasEnv, DESKTOP, type CanvasEnv, type Pt } from './helpers/canvas-env';

let env: CanvasEnv;
let rendered: Promise<void> = Promise.resolve();
const toasts: string[] = [];

const all = (sel: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(sel)];
const el = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const button = (action: 'own' | 'off', n = 0): HTMLElement => all(`[data-module-supply="${action}"]`)[n];
const partsOf = (defId: string): CircuitPartInstance[] => (state.circuit?.parts ?? []).filter((p) => p.partDefId === defId);
const battery = (): CircuitPartInstance => partsOf('battery')[0];
const inst = (n = 0): ActiveComponentInstance => state.active[n];
const pinOf = (instanceId: string, pinId: string): Pt => listModulePins().find((p) => p.instanceId === instanceId && p.pinId === pinId)!;
const partPin = (partId: string, pinId: string): Pt => getModuleLinkHost()!.listTargets().find((p) => p.partId === partId && p.pinId === pinId)!.pt;
const steps = (): number => state.undoStack.length;

async function show(): Promise<void> {
  appBus.emit('workspace:recompute');
  await rendered;
}

async function giveBattery(n = 0): Promise<void> {
  button('own', n).click();
  await vi.waitFor(() => expect(inst(n).supplyNets).toBeDefined());
  await rendered;
}

function undo(): void {
  restoreSnapshot(state.undoStack.pop()!);
  appBus.emit('workspace:recompute');
}

/** A drag with the mouse, from one place on the canvas to another. */
function drag(from: Element, start: Pt, end: Pt): void {
  const [a, b] = [env.toClient(start), env.toClient(end)];
  env.pointer('pointerdown', from, 1, a, 'mouse');
  env.pointer('pointermove', window, 1, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'mouse');
  env.pointer('pointermove', window, 1, b, 'mouse');
  env.pointer('pointerup', window, 1, b, 'mouse');
}

beforeAll(() => { env = createCanvasEnv(); });
afterAll(() => {
  env.release();
  env.restoreWindow();
  document.body.innerHTML = '';
});

beforeEach(() => {
  settingsStore.applyPreset('intermediate');
  toasts.length = 0;
  env.reset(() => {
    const d = deriveWorkspace();
    renderActiveComponentsInspector(d.dipStates, d.supplies);
    renderWarnings(d.warnings);
    rendered = syncHardwareCircuitUi(d);
  });
  env.setViewport(DESKTOP);
  appBus.on('supply:own', ({ instanceId }) => { void giveOwnSupply(instanceId); });
  appBus.on('supply:off', ({ instanceId }) => takeOffSupply(instanceId));
  appBus.on('ui:toast', ({ msg }) => { toasts.push(msg); });
});

afterEach(async () => {
  await rendered;
  env.release();
  setLocale('en');
  settingsStore.applyPreset('beginner');
});

describe('one click in the module card', () => {
  it.each(['kcomp-v2', 'esp32-s3-devkit'])('servo on 4 AA with a common GND, in one undo step (%s)', async (boardId) => {
    setActiveBoard(boardId);
    state.boardId = boardId;
    await addComponent('sg90-180');
    await show();
    const before = computeUsbCurrent().total;
    expect([button('own').textContent, el('.comp-supply-row').textContent]).toEqual(['Own battery (4× AA)', expect.stringContaining('Does the board restart')]);

    const from = steps();
    await giveBattery();
    expect(steps() - from).toBe(1);
    expect(battery().params).toMatchObject({ cellType: 'AA', cells: 4 });
    expect(battery().pinNets['-']).toBe('NET_GND');
    expect(inst().supplyNets).toEqual({ '5V': battery().pinNets['+'] });
    expect(inst().pinMap.GND, 'the ground wire of the servo stays').toBeTruthy();
    expect(inst().pinMap['5V']).toBeUndefined();
    expect([getPendingPins(), document.querySelector('.comp-action-note')]).toEqual([[], null]);
    expect(before - computeUsbCurrent().total, 'only the logic part of the module is left on the board').toBe(180);
    expect(computeSupplies()[0]).toMatchObject({ state: 'connected', report: { findings: [{ id: 'SUP-08', severity: 'hint' }] } });

    const plusWire = el('[data-circuit-wire^="mwire::"]');
    expect(plusWire.dataset.netId).toBe(battery().pinNets['+']);
    expect(document.querySelector(`[data-wire-key="${inst().instanceId}::5V"]`), 'no wire to the board any more').toBeNull();
    expect(el('.comp-supply-row').textContent).toContain('Power comes from BT1 (4× AA).');

    undo();
    await rendered;
    expect([state.circuit?.parts ?? [], inst().supplyNets, Boolean(inst().pinMap['5V'])]).toEqual([[], undefined, true]);
  });

  it('a double click is one step: one battery, and one undo takes it away', async () => {
    await addComponent('sg90-180');
    await show();
    const from = steps();
    const { instanceId } = inst();
    await Promise.all([giveOwnSupply(instanceId), giveOwnSupply(instanceId)]);
    expect([partsOf('battery').length, steps() - from]).toEqual([1, 1]);

    undo();
    await rendered;
    expect([state.circuit?.parts ?? [], inst().supplyNets]).toEqual([[], undefined]);
  });

  it('a second servo joins the same battery, and "Back to 5 V" takes one off again', async () => {
    await addComponent('sg90-180');
    await addComponent('sg90-180');
    await show();
    await giveBattery(0);
    expect(button('own').textContent).toBe('Connect to BT1 (4× AA)');
    button('own').click();
    await vi.waitFor(() => expect(inst(1).supplyNets).toEqual(inst(0).supplyNets));
    await rendered;
    expect([partsOf('battery').length, all('[data-circuit-wire^="mwire::"]').length]).toEqual([1, 2]);
    expect(computeSupplies()[0].report!.loadMa).toBe(360);

    button('off', 0).click();
    expect([inst(0).supplyNets, Boolean(inst(0).pinMap['5V']), inst(1).supplyNets === undefined]).toEqual([undefined, true, false]);
  });

  it('motor driver: the open motor supply has a pad and a button, the battery feeds M_VM and M_GND', async () => {
    await addComponent('tb6612fng');
    await addComponent('dc-motor');
    await show();
    expect(el('.comp-supply-row').textContent).toContain('M_VM is open');
    expect(all('[data-opt-pin]').map((p) => p.dataset.optPin)).toEqual(expect.arrayContaining(['M_VM', 'M_GND']));
    await giveBattery();
    expect(inst().supplyNets).toEqual({ M_VM: battery().pinNets['+'], M_GND: 'NET_GND' });
    expect(all('[data-opt-pin="M_VM"], [data-opt-pin="M_GND"]')).toEqual([]);
    expect(button('off').textContent).toBe('Disconnect');
    const card = el('.supply-card');
    expect(card.textContent).toContain('Calculated for motors without load.');
    expect([...card.querySelectorAll('[data-supply-loads] li')].map((li) => li.textContent)).toEqual([
      expect.stringMatching(/: 2\.5 to 13\.5 V allowed, 6\.0 V here/), expect.stringMatching(/: 3\.0 to 6\.0 V allowed, 6\.0 V here/)
    ]);
  });

  it('Beginner sees none of it, until the project has a battery', async () => {
    settingsStore.applyPreset('beginner');
    await addComponent('sg90-180');
    await addComponent('tb6612fng');
    await show();
    expect([all('[data-module-supply]'), all('[data-opt-pin]')]).toEqual([[], []]);
    state.circuit = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { cellType: 'AA', cells: 4 } }).doc;
    await show();
    expect(all('[data-module-supply]').map((b) => b.textContent)).toEqual(['Connect to BT1 (4× AA)', 'Connect to BT1 (4× AA)']);
  });
});

describe('wires by hand', () => {
  /** Servo and an unwired pack of 4 AA; returns the id of the battery. */
  async function servoAndBattery(): Promise<string> {
    await addComponent('sg90-180');
    const { doc, part } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { cellType: 'AA', cells: 4 }, workbenchPos: { x: 1000, y: 560 } });
    state.circuit = doc;
    await show();
    return part.id;
  }

  it('from the battery to the servo: the plus wire moves, and SUP-07 asks for the common GND', async () => {
    const id = await servoAndBattery();
    const from = steps();
    drag(el(`[data-circuit-card="${id}"] [data-pin-id="+"]`), partPin(id, '+'), pinOf(inst().instanceId, '5V'));
    expect(steps() - from).toBe(1);
    expect(inst().supplyNets).toEqual({ '5V': battery().pinNets['+'] });
    expect(toasts.at(-1)).toMatch(/^Connected BT1:\+ ↔ .+ 5V \(VMOT\)$/);

    expect(computeSupplies()[0].report!.findings[0]).toMatchObject({ id: 'SUP-07', severity: 'error' });
    expect(el('.supply-card').className).toContain('is-bad');
    expect(el('.supply-card').textContent).toContain('no common GND');
    el('[data-supply-ground]').click();
    await rendered;
    expect([battery().pinNets['-'], el('.supply-card').className.includes('is-ok'), document.querySelector('[data-supply-ground]')]).toEqual(['NET_GND', true, null]);
  });

  it('from the servo to the battery, and back to the board', async () => {
    const id = await servoAndBattery();
    const fiveVolt = inst().pinMap['5V']!;
    const boardPt = boardToMaster(getActiveBoard().pins[fiveVolt].x, getActiveBoard().pins[fiveVolt].y);
    const isAtPin = (h: Element): boolean => [...h.querySelectorAll('circle')].some((c) => Math.hypot(Number(c.getAttribute('cx')) - boardPt.x, Number(c.getAttribute('cy')) - boardPt.y) < 1);
    drag([...document.querySelectorAll('#handlesLayer .wire-drag-handle')].find(isAtPin)!, boardPt, partPin(id, '+'));
    await rendered;
    expect([inst().supplyNets, inst().pinMap['5V']]).toEqual([{ '5V': battery().pinNets['+'] }, undefined]);

    // The end at the servo is the one to grab; dropped beside every pin it changes nothing.
    const grab = (): Element => document.querySelector('[data-circuit-wire^="mwire::"] .wire-drag-handle')!;
    const at = pinOf(inst().instanceId, '5V');
    drag(grab(), at, { x: 40, y: 660 });
    expect(inst().supplyNets).toBeDefined();
    drag(grab(), at, boardPt);
    expect([inst().supplyNets, inst().pinMap['5V']]).toEqual([undefined, fiveVolt]);
  });

  it('two clicks: the pin of the battery, then the pin of the servo', async () => {
    const id = await servoAndBattery();
    expect(document.querySelector('[data-module-pin]')).toBeNull();
    el(`[data-circuit-card="${id}"] [data-pin-id="+"]`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const hit = document.querySelector(`[data-module-pin="${inst().instanceId}::5V"]`)!;
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(inst().supplyNets).toEqual({ '5V': battery().pinNets['+'] });
    expect(document.querySelector('[data-module-pin]')).toBeNull();
  });

  it('deleting the wire or the battery puts the servo back on the board', async () => {
    await addComponent('sg90-180');
    await show();
    await giveBattery();
    el('[data-circuit-wire^="mwire::"] .wire-hit-path').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect([inst().supplyNets, Boolean(inst().pinMap['5V'])]).toEqual([undefined, true]);

    await giveBattery();
    expect(partsOf('battery').length, 'the battery without a load is used again').toBe(1);
    el('[data-remove-cpart], [data-del-cpart]').click();
    await rendered;
    expect([state.circuit?.parts.length, inst().supplyNets, Boolean(inst().pinMap['5V'])]).toEqual([0, undefined, true]);
    expect(toasts.at(-1)).toMatch(/own supply disconnected$/);
  });
});

describe('card and warnings', () => {
  it.each([
    ['en', 'Suits', 'In a short circuit the battery delivers several amperes'],
    ['de', 'Passt für', 'Bei einem Kurzschluss liefert die Batterie mehrere Ampere'],
    ['sq', 'I përshtatet', 'Në një lidhje të shkurtër bateria jep disa amper']
  ] as const)('%s: suits, limits, the short circuit note, a switch but no fuse', async (locale, suits, note) => {
    await setLocaleAsync(locale);
    await addComponent('sg90-180');
    await show();
    await giveBattery();
    const card = el('.supply-card');
    expect(card.querySelector('summary')!.textContent).toContain(suits);
    expect(card.querySelector('[data-supply-short]')!.textContent).toContain(note);
    expect([...card.querySelectorAll<HTMLElement>('[data-supply-insert]')].map((b) => b.dataset.supplyInsert)).toEqual(['switch']);
    expect(card.textContent).not.toMatch(/supply\.|\{\w+\}|undefined|NaN/);
    el('[data-supply-insert="switch"]').click();
    await rendered;
    expect([el('.supply-card').className.includes('is-ok'), document.querySelector('[data-supply-insert]'), document.querySelector('[data-supply-hint]')]).toEqual([true, null, null]);
    expect(Object.values(partsOf('switch')[0].pinNets), 'the servo hangs behind the switch').toEqual(expect.arrayContaining([battery().pinNets['+'], inst().supplyNets!['5V']]));
    expect(inst().supplyNets!['5V']).not.toBe(battery().pinNets['+']);

    // A second servo joins behind the switch as well, not right at the battery.
    await addComponent('sg90-180');
    await show();
    button('own').click();
    await vi.waitFor(() => expect(inst(1).supplyNets).toEqual(inst(0).supplyNets));
    await rendered;
  });

  it('too much for the battery of the board: the warning and the card offer the servo a battery of its own', async () => {
    await addComponent('sg90-180');
    await addComponent('sg90-180');
    await addComponent('sg90-180');
    const { doc, part } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: { cellType: 'AA', cells: 8 } });
    state.circuit = connectToJack(doc, deriveWorkspace().board, part.id);
    await show();
    expect(computeSupplies()[0].report!.findings.map((f) => f.id)).toContain('SUP-05');
    const quick = el('#warningsBar [data-quick-supply]');
    expect([quick.textContent, el('[data-supply-own]').textContent]).toEqual([expect.stringMatching(/: own battery$/), expect.stringMatching(/: own battery$/)]);
    quick.click();
    await vi.waitFor(() => expect(partsOf('battery').length).toBe(2));
    await rendered;
    expect(state.active.filter((i) => i.supplyNets).length).toBe(1);
    expect(computeSupplies().map((s) => Boolean(s.report?.input))).toEqual([true, false]);
  });

  it('too much for USB: the same way out', async () => {
    for (let i = 0; i < 3; i++) await addComponent('sg90-180');
    await show();
    expect(all('#warningsBar [data-quick-supply]').length).toBe(1);
    settingsStore.applyPreset('beginner');
    await show();
    expect(all('#warningsBar [data-quick-supply]').length, 'not for Beginner').toBe(0);
  });

  it('the pin table of the module names the voltage for a battery', async () => {
    openComponentInfo('tb6612fng');
    const chips = all('#infoModalBody .info-pin-row').map((r) => r.textContent!.replace(/\s+/g, ' ').trim());
    expect(chips.find((c) => c.startsWith('M_VM'))).toContain(t('info.pinSupply', { min: '4.5', max: '13.5' }));
    expect(getCompDef('sg90-180')!.pins.find((p) => p.id === '5V')!.supply!.maxV).toBe(6);
  });
});
