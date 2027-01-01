// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #247, #250 A motor or a lamp at a connector that hangs on 5 V, 3.3 V or a signal pin of the board draws its current from USB, or from what feeds the board
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { deriveWorkspace } from '../core/derive-workspace';
import { setLocale } from '../i18n/index';
import type { DerivedWorkspace, Design, WarningItem } from '../types';
import { designWith } from './helpers/design';
import { battery, circuitOf, motor, relay, terminal, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];
const BASE_MA = BOARD.electrical.baseCurrentMa;

const withCircuit = (placed: ReadonlyArray<Placed>, compIds: ReadonlyArray<string> = []): Design => designWith(BOARD.id, { circuit: circuitOf(...placed) }, compIds);
const derive = (...placed: ReadonlyArray<Placed>): DerivedWorkspace => deriveWorkspace(withCircuit(placed));
/** What the circuit adds to the current of the board. */
const added = (...placed: ReadonlyArray<Placed>): number => derive(...placed).usbCurrent.total - BASE_MA;
const usbWarning = (design: Design): WarningItem | undefined => deriveWorkspace(design).warnings.find((w) => w.text.startsWith('5V USB Power Warning'));

beforeEach(() => setLocale('en'));

describe('the current of the board', () => {
  it('counts a motor at 5 V, a lamp at 3.3 V and an LED strip, each with a line of its own', () => {
    const { usbCurrent } = derive(...motor('5V', 'M', 300), terminal({ '1': '3V3', '2': 'GND' }, 20), terminal({ '1': '5V', '2': 'D5', '3': 'GND' }, 60));
    expect(usbCurrent.lines.slice(1).map((l) => `${l.label}: ${l.amount}`)).toEqual(['Load at J1: 300', 'Load at J2: 20', 'Load at J3: 60']);
    expect(usbCurrent.total).toBe(BASE_MA + 380);
  });

  it('has no line for a load that does not run at the same time as the others (#256)', () => {
    const { usbCurrent } = derive(terminal({ '1': 'D5', '2': 'GND' }, 30), terminal({ '1': '5V', '2': 'D5' }, 20), terminal({ '1': '3V3', '2': 'GND' }, 5));
    expect(usbCurrent.lines.slice(1).map((l) => `${l.label}: ${l.amount}`)).toEqual(['Load at J1: 30', 'Load at J3: 5']);
  });

  it('with more switches than it can try, all loads count: rather too much than too little', () => {
    const sides = (count: number): Placed[] => Array.from({ length: count }, (_, i): Placed[] =>
      [['switch', { '2': '5V', '1': `A${i}`, '3': `B${i}` }], terminal({ '1': `A${i}`, '2': 'GND' }, 1), terminal({ '1': `B${i}`, '2': 'GND' }, 2)]).flat();
    expect([10, 11].map((count) => added(...sides(count)))).toEqual([20, 33]);
  });

  it('counts nothing while the circuit is open, and nothing that hangs on another supply', () => {
    expect(added(terminal({ '1': '5V', '2': 'M' }, 300))).toBe(0);
    expect(added(terminal({ '1': '5V', '2': 'GND' }))).toBe(0);
    expect(added(...motor('VIN', 'M', 300))).toBe(0);
    expect(added(battery('VMOT'), ...motor('VMOT', 'M', 300))).toBe(0);
  });

  it('a load that a battery can feed as well counts there, not twice', () => {
    const either = derive(battery('BAT'), relay('OUT', 'BAT', '5V'), terminal({ '1': 'OUT', '2': 'GND' }, 300));
    expect([either.usbCurrent.total, either.supplies[0].report!.connectorLoads.map((l) => l.ref)]).toEqual([BASE_MA, ['J1']]);
  });

  it('a battery at the 5 V pin delivers it with the current of the board, once', () => {
    const { usbCurrent, currentBudget, supplies } = derive(battery('BAT'), ['diode', { A: 'BAT', K: '5V' }], ...motor('5V', 'M', 300));
    expect(usbCurrent.total).toBe(BASE_MA + 300);
    expect(supplies[0].report).toMatchObject({ loadMa: BASE_MA + 300, connectorLoads: [] });
    expect(currentBudget).toMatchObject({ total: BASE_MA + 300, ref: 'BT1' });
    const atPin = derive(battery('BAT'), ['diode', { A: 'BAT', K: '5V' }], terminal({ '1': '5V', '2': 'D5' }, 30));
    expect([atPin.usbCurrent.total, atPin.supplies[0].report!.loadMa, atPin.supplies[0].report!.connectorLoads]).toEqual([BASE_MA + 30, BASE_MA + 30, []]);
  });

  it.each([
    ['a pin that is HIGH', [terminal({ '1': 'D5', '2': 'GND' }, 30)], 30],
    ['a pin that is LOW, from 5 V', [terminal({ '1': '5V', '2': 'D5' }, 30)], 30],
    ['two pins, once', [terminal({ '1': 'D5', '2': 'D6' }, 30)], 30],
    ['a pin and 5 V, whichever way the relay turns it', [relay('M', '5V', 'GND'), terminal({ '1': 'D5', '2': 'M' }, 30)], 30],
    ['a pin with two of them, one at a time', [terminal({ '1': 'D5', '2': 'GND' }, 30), terminal({ '1': '5V', '2': 'D5' }, 20)], 30],
    ['5 V beside another one that a pin leads home', [terminal({ '1': '5V', '2': 'GND' }, 30), terminal({ '1': '5V', '2': 'D5' }, 20)], 50],
    ['two pins in a row with two others, all at the same time', [terminal({ '1': '5V', '2': 'D5' }, 10), terminal({ '1': 'D6', '2': 'D5' }, 20), terminal({ '1': 'D6', '2': 'GND' }, 30)], 60],
    ['each side of a relay, one at a time', [relay('5V', 'A', 'B'), terminal({ '1': 'A', '2': 'GND' }, 200), terminal({ '1': 'B', '2': 'GND' }, 300)], 300],
    ['a pin or a switch that leads it home, beside one at the other side of the switch', [['switch', { '1': 'A', '2': 'D5', '3': 'GND' }], terminal({ '1': '5V', '2': 'D5' }, 10), terminal({ '1': 'D6', '2': 'A' }, 20)], 30],
    ['a pin or a relay that feeds it, beside one at the other side of the relay', [relay('D5', '5V', 'A'), terminal({ '1': 'D5', '2': 'GND' }, 10), terminal({ '1': 'A', '2': 'GND' }, 20)], 30]
  ] satisfies ReadonlyArray<[string, Placed[], number]>)('counts a load at %s', (_, placed, ma) => {
    expect(added(...placed)).toBe(ma);
  });

  it.each([
    ['a battery', [battery('BAT'), terminal({ '1': 'BAT', '2': 'D5' }, 30)]],
    ['a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), terminal({ '1': 'IN', '2': 'D5' }, 30)]],
    ['VIN', [terminal({ '1': 'VIN', '2': 'D5' }, 30)]],
    ['a power supply outside, and only its data line is at the pin', [terminal({ '1': 'IN', '2': 'GND' }), terminal({ '1': 'IN', '2': 'D5', '3': 'GND' }, 1500)]]
  ] satisfies ReadonlyArray<[string, Placed[]]>)('counts nothing at a pin when the current comes from %s', (_, placed) => {
    expect(added(...placed)).toBe(0);
  });

  it('a circuit that was drawn for another board counts nothing', () => {
    const design = withCircuit(motor('5V', 'M', 300));
    expect(deriveWorkspace({ ...design, circuit: { ...design.circuit!, boardId: 'esp32-s3-devkit' } }).usbCurrent.total).toBe(BASE_MA);
  });
});

describe('the warning about USB', () => {
  it('names the connector that draws most, and leads there', () => {
    const design = withCircuit([terminal({ '1': '5V', '2': 'GND' }, 100), ...motor('5V', 'M', 800)], ['mq2']);
    const id = design.circuit!.parts.find((p) => p.refDes === 'J2')!.id;
    const warning = usbWarning(design)!;
    expect(warning.text).toMatch(/^5V USB Power Warning \(~\d+ mA \/ 500 mA limit\): Load at J2 draws up to 800 mA of it\. Give it a battery/);
    expect(warning.target).toEqual({ circuitPartId: id, panIfOffscreen: true });
  });

  it('leads to the module when that draws more', () => {
    const design = withCircuit(motor('5V', 'M', 100), ['ds18b20', 'mq2', 'mq3', 'mq7']);
    const warning = usbWarning(design)!;
    expect(warning.text).toMatch(/High-draw modules/);
    expect(warning.target).toEqual({ instanceId: design.active.find((a) => a.compId === 'mq2')!.instanceId, panIfOffscreen: true });
  });

  it('is silent with a battery for the motor, or one that feeds the board', () => {
    expect(usbWarning(withCircuit([battery('VMOT'), ...motor('VMOT', 'M', 800)]))).toBeUndefined();
    expect(usbWarning(withCircuit([battery('BAT'), ['diode', { A: 'BAT', K: '5V' }], ...motor('5V', 'M', 800)]))).toBeUndefined();
  });
});
