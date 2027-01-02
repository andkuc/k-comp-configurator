// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #259 A battery or an adapter whose two wires meet, straight or over the parts of a lead: which parts do it, and what card and warnings say
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, listShieldConnectors, QUICK_SOURCES, resolvePartChoice } from '../core/circuit';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, pickOwnSupply } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { SupplyStatus } from '../types';
import { battery, circuitOf, diode, fuse, motor, relay, resistor, slide, terminal, to5V, type Placed } from './helpers/load-circuits';
import { state } from './helpers/project-state';
import { showSupplyCard, textOf, warningsOfSource } from './helpers/supply-card';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];
const statusOf = (...placed: ReadonlyArray<Placed>): SupplyStatus => computeSupplyStatuses(BOARD, circuitOf(...placed), BOARD.electrical.baseCurrentMa, [])[0];

beforeEach(() => { resetArchEnv('kcomp-v2'); setLocale('en'); settingsStore.applyPreset('professional', false); });

it.each<[string, string[], Placed[]]>([
  ['the same wire', [], [battery('BAT', 'BAT')]],
  ['both at GND', [], [battery('GND', 'GND')]],
  ['a fuse', ['F1'], [battery('BAT'), fuse('BAT', 'GND')]],
  ['a fuse straight to a minus without GND', ['F1'], [battery('BAT', 'BACK'), fuse('BACK', 'BAT')]],
  ['two fuses, one in each wire', ['F1', 'F2'], [battery('BAT', 'BACK'), fuse('BAT', 'GND'), fuse('BACK', 'GND')]],
  ['the switch of the battery, with a fuse behind it at GND', ['SW1', 'F1'], [battery('BAT'), slide('OUT', 'BAT'), fuse('OUT', 'GND')]],
  ['a lead that ends at GND', ['F1', 'D1'], [battery('BAT'), fuse('BAT', 'F'), diode('F', 'GND'), terminal({ '1': 'F', '2': 'M' })]],
  ['a regulator with its output at GND', ['U1'], [battery('BAT', 'GND', { cells: 6 }), to5V('BAT', 'GND')]],
  ['a fuse behind the diode of the jack', ['F1'], [battery('DC_IN', 'GND', { cells: 6 }), fuse('VIN', 'GND')]],
  ['an adapter', ['F1'], [['dc-adapter', { '+': 'BAT', '-': 'GND' }], fuse('BAT', 'GND')]],
  ['swapped wires as well', ['F1'], [battery('GND', '5V'), fuse('5V', 'GND')]],
  ['a slide switch whose second contact hangs at GND', ['SW1'], [battery('BAT'), slide('OUT', 'BAT', 'GND')]]
])('short circuit: %s', (_name, shortOver, placed) => {
  const status = statusOf(...placed);
  expect([status.state, status.shortOver, status.report]).toEqual(['short', shortOver, undefined]);
});

it.each<[string, Placed[]]>([
  ['a motor with its MOSFET and its flyback diode', [battery('BAT'), ...motor('BAT', 'M')]],
  ['a switch that turns the board on or joins it with GND', [battery('BAT'), slide('BAT', 'OUT', 'GND')]],
  ['a resistor, an LED and a relay coil', [battery('BAT'), resistor('BAT', 'GND', 10), ['led', { A: 'BAT', K: 'GND' }], ['relay', { COIL1: 'BAT', COIL2: 'GND' }]]],
  ['a diode against swapped wires', [battery('BAT'), diode('GND', 'BAT')]],
  ['a fuse at GND while the minus wire is missing', [battery('BAT', 'BACK'), fuse('BAT', 'GND')]],
  ['a button and a relay: nobody knows when they close', [battery('BAT'), ['button', { '1': 'BAT', '2': 'GND' }], relay('BAT', 'GND')]],
  ['a source with one wire or none', [['battery', { '+': 'GND' }], ['battery', { '-': 'GND' }], ['battery', {}], fuse('BAT', 'GND')]]
])('no short circuit: %s', (_name, placed) => {
  expect(computeSupplyStatuses(BOARD, circuitOf(...placed), 100, []).filter((s) => s.state === 'short' || s.shortOver)).toEqual([]);
});

it('no short circuit: nothing the app wires itself, every source at the jack and at every connector, with all that belongs into its lead', () => {
  for (const board of Object.values(BOARDS)) {
    for (const choice of ['battery:4xAA', ...QUICK_SOURCES]) {
      const { partDefId, params } = resolvePartChoice(choice);
      const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params });
      const wired = [connectToJack(doc, board, part.id), ...listShieldConnectors(doc, board, part.id).map((c) => connectToShield(doc, board, part.id, c, 100))].filter((c) => c !== doc);
      for (const circuit of wired.flatMap((c) => [c, insertLeadParts(c, board, part.id, ['switch', 'fuse', 'diode'], 100)])) {
        expect(computeSupplyStatuses(board, circuit, 100, []).map((s) => [s.state, s.stopsAt]), `${board.id} ${choice}`).toEqual([['connected', undefined]]);
      }
    }
  }
});

it('every source has its own', () => {
  const circuit = circuitOf(battery('A'), battery('B'), fuse('B', 'GND'), fuse('A', '5V'));
  expect(computeSupplyStatuses(BOARD, circuit, 100, []).map((s) => s.shortOver)).toEqual([undefined, ['F1']]);
});

describe('card and warnings', () => {
  const cardOf = (...placed: ReadonlyArray<Placed>): HTMLElement => showSupplyCard(circuitOf(...placed));
  const warningsOf = (): unknown[] => warningsOfSource().map((w) => [w.critical, w.text]);

  it('have one sentence and nothing else: no run time, no other findings, no buttons', () => {
    // Without the fuse F2 the card says how long it lasts and wants a diode and a switch
    const lead: Placed[] = [battery('BAT', 'GND', { cells: 8 }), fuse('BAT', 'VIN')];
    expect(cardOf(...lead).querySelectorAll('details, button').length).toBeGreaterThan(1);
    expect(warningsOf()).toEqual([[true, expect.stringMatching(/^No diode between BT1 and Pin VIN/)]]);
    const card = cardOf(...lead, fuse('BAT', 'GND'));
    const text = 'Short circuit through F2: nothing between plus and minus of BT1 draws current. Take this connection out before you plug in BT1.';
    expect([textOf(card), card.className, card.querySelectorAll('details, button, p').length]).toEqual([text, 'supply-card is-bad', 0]);
    expect(warningsOf()).toEqual([[true, text]]);
  });

  it('name no part when a wire does it', () => {
    expect(textOf(cardOf(battery('BAT', 'BAT')))).toBe('Short circuit: plus and minus of BT1 are joined directly. Separate them before you plug in BT1.');
    expect(warningsOf()).toHaveLength(1);
  });

  it.each([
    ['de', 'Kurzschluss über F1: Zwischen Plus und Minus von BT1 liegt', 'Kurzschluss: Plus und Minus von BT1 sind'],
    ['sq', 'Lidhje e shkurtër përmes F1: mes plusit dhe minusit të BT1', 'Lidhje e shkurtër: plusi dhe minusi i BT1']
  ] as const)('in %s', async (lang, byFuse, byWire) => {
    await setLocaleAsync(lang);
    expect(textOf(cardOf(battery('BAT'), fuse('BAT', 'GND')))).toContain(byFuse);
    expect(textOf(cardOf(battery('BAT', 'BAT')))).toContain(byWire);
  });
});

it('no servo is sent to a battery that is shorted', async () => {
  await addComponent('sg90-180');
  const load = getWouldBeLoad(state.active, state.active[0])!;
  const choiceWith = (there: ReadonlyArray<string>, ...placed: ReadonlyArray<Placed>): string | undefined => {
    const circuit = circuitOf(battery('VMOT', 'GND', { cells: 4, chemistry: 'nimh' }), ...placed);
    const loads = there.map((net, i) => ({ ...load, instanceId: `other_${i}`, netId: `NET_${net}` }));
    return pickOwnSupply(circuit, computeSupplyStatuses(BOARD, circuit, 100, [], loads), load)?.supply.refDes;
  };
  expect([choiceWith(['VMOT']), choiceWith([])]).toEqual(['BT1', 'BT1']);
  expect([choiceWith(['VMOT'], fuse('VMOT', 'GND')), choiceWith([], fuse('VMOT', 'GND'))]).toEqual([undefined, undefined]);
});

it('the two ground pins of a driver are one point: plus at one and minus at the other is a short circuit', async () => {
  await addComponent('tb6612fng');
  const load = getWouldBeLoad(state.active, state.active[0])!;
  const circuit = circuitOf(battery('A', 'B'), fuse('A', 'C'));
  const [status] = computeSupplyStatuses(BOARD, circuit, 100, [], [{ ...load, netId: 'NET_C', groundNets: ['NET_A', 'NET_B'] }]);
  expect([status.state, status.shortOver]).toEqual(['short', []]);
});
