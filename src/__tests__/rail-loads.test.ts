// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #247 A motor or a lamp at a connector that hangs on 5 V or 3.3 V of the board draws its current from USB, or from what feeds the board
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
