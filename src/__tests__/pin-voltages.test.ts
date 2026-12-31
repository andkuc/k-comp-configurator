// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #253 More voltage at a signal pin than the chip is made for: from a battery, an adapter, a regulator, or 5 V on a 3.3 V board
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { listRailVoltages } from '../core/board-nets';
import { assignPartPinNet, measureCircuit } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { pinVoltageRule } from '../core/hardware';
import { listPinVoltages, pinLimitV } from '../core/power';
import { setLocale } from '../i18n/index';
import type { CircuitDocument, WarningItem } from '../types';
import { createDice } from './design-record/dice';
import { designWith, warningsOf } from './helpers/design';
import { battery, circuitOf, motor, resistor, terminal, type Pins, type Placed } from './helpers/load-circuits';
import { makeRandom } from './helpers/section-oracle';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];

/** 6 AA cells: 9 V, and 9.6 V when they are new. */
const nineVolts = (plus = 'BAT', minus = 'GND'): Placed => battery(plus, minus, { cells: 6 });
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const led = (anode: string, cathode: string): Placed => ['led', { A: anode, K: cathode }];
const pot = (a: string, wiper: string, b: string): Placed => ['potentiometer', { '1': a, '2': wiper, '3': b }, { resistanceOhm: 10_000 }];
const pnp = (pins: Pins): Placed => ['pnp', pins];
const wire = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const fourAA = (plus = 'BAT'): Placed => battery(plus, 'GND', { cells: 4 });
const regulator = (regModel: string, input: string, output: string, ground = 'GND'): Placed => ['lm78xx', { IN: input, OUT: output, GND: ground }, { regModel }];

/** What a part with a switch in it is for the multimeter while that stands in one of its two positions. */
const IN_POSITION: Readonly<Record<string, (pins: Pins, isTurned: boolean) => Placed[]>> = {
  button: (pins, isTurned) => (isTurned ? [wire(pins['1'], pins['2'])] : []),
  switch: (pins, isTurned) => [wire(pins['2'], pins[isTurned ? '3' : '1'])],
  relay: (pins, isTurned) => [wire(pins.COM, pins[isTurned ? 'NO' : 'NC'])],
  potentiometer: (pins, isTurned) => [resistor(pins['1'], pins['3'], 10_000), wire(pins['2'], pins[isTurned ? '3' : '1'])]
};
const RANDOM_PARTS: ReadonlyArray<(net: () => string) => Placed> = [
  (net) => resistor(net(), net(), 1000), (net) => resistor(net(), net(), 10_000), (net) => resistor(net(), net(), 47_000),
  (net) => ['diode', { A: net(), K: net() }], (net) => led(net(), net()), (net) => ['nmos', { G: net(), D: net(), S: 'GND' }],
  (net) => button(net(), net()), (net) => button(net(), net()), (net) => ['switch', { '1': net(), '2': net(), '3': net() }],
  (net) => ['relay', { COM: net(), NO: net(), NC: net() }], (net) => pot(net(), net(), net())
];

/** `D5 9.6 BT1 SW1`: the pin, the voltage, where it comes from and the part at the pin. */
const voltagesAt = (board: typeof KCOMP, ...placed: ReadonlyArray<Placed>): string[] =>
  listPinVoltages(board, { ...circuitOf(...placed), boardId: board.id })
    .map(({ net, volts, from, via }) => `${net.label} ${Number(volts.toFixed(1))} ${'part' in from ? from.part.refDes : from.rail.label} ${via.refDes}`);

const warningsIn = (boardId: string, circuit: CircuitDocument): WarningItem[] => warningsOf(designWith(boardId, { circuit: { ...circuit, boardId } }), [pinVoltageRule]);

beforeEach(() => setLocale('en'));

describe('the voltage that arrives at a pin', () => {
  it.each([
    ['a battery straight at the pin', [nineVolts('D5')], ['D5 9.6 BT1 BT1']],
    ['a button, and the pull-down does not help', [nineVolts(), button('BAT', 'D5'), resistor('D5', 'GND', 10_000)], ['D5 9.6 BT1 SW1']],
    ['a pull-up, and the button to GND is open', [nineVolts(), resistor('BAT', 'D5', 10_000), button('D5', 'GND')], ['D5 9.6 BT1 R1']],
    ['a second battery the wrong way round in the lead', [nineVolts(), battery('BAT', 'D5', { cells: 2 })], ['D5 6.4 BT1 BT2']],
    ['a motor', [nineVolts(), terminal({ '1': 'BAT', '2': 'D5' }, 300)], ['D5 9.6 BT1 J1']],
    ['the coil of a relay', [nineVolts(), ['relay', { COIL1: 'BAT', COIL2: 'D5' }]], ['D5 9.6 BT1 K1']],
    ['the contact of a relay', [nineVolts(), ['relay', { COM: 'D5', NO: 'BAT', NC: 'GND' }]], ['D5 9.6 BT1 K1']],
    ['a buzzer', [nineVolts(), ['buzzer', { '1': 'BAT', '2': 'D5' }]], ['D5 9.6 BT1 BZ1']],
    ['an LED takes its forward voltage', [nineVolts(), resistor('BAT', 'A', 330), led('A', 'D5')], ['D5 7.5 BT1 D1']],
    ['an RGB LED with a common anode', [nineVolts(), ['rgb-led', { COM: 'BAT', R: 'D5' }, { commonType: 'anode' }]], ['D5 7.6 BT1 D1']],
    ['the base of a PNP transistor', [nineVolts(), pnp({ E: 'BAT', B: 'B', C: 'M' }), resistor('B', 'D5', 1000)], ['D5 8.9 BT1 R1']],
    ['the collector of a PNP transistor', [nineVolts(), pnp({ E: 'BAT', B: 'B', C: 'D5' })], ['D5 9.6 BT1 Q1']],
    ['the wiper of a potentiometer at its end', [nineVolts(), pot('BAT', 'D5', 'GND')], ['D5 9.6 BT1 RV1']],
    ['switch, fuse and diode in the lead', [nineVolts(), ['switch', { '2': 'BAT', '1': 'S' }], ['fuse', { '1': 'S', '2': 'F' }], ['diode', { A: 'F', K: 'D5' }, { diodeType: '1N4007' }]], ['D5 8.9 BT1 D1']],
    ['the jack of the board, behind its diode', [['dc-adapter', { '+': 'DC_IN', '-': 'GND' }, { volts: 9 }], button('VIN', 'D5')], ['D5 8.2 PS1 SW1']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('%s', (_, placed, expected) => {
    expect(voltagesAt(KCOMP, ...placed)).toEqual(expected);
  });

  it.each([
    ['a divider', [nineVolts(), resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000)], ['D5 4.8 BT1 R1']],
    ['a divider with two resistors below', [nineVolts(), resistor('BAT', 'D5', 10_000), resistor('D5', 'N', 4700), resistor('N', 'GND', 4700)], ['D5 4.6 BT1 R1']],
    ['a potentiometer behind a resistor', [nineVolts(), resistor('BAT', 'T', 10_000), pot('T', 'D5', 'GND')], ['D5 4.8 BT1 RV1']],
    ['an LED to GND beside the pin', [nineVolts(), resistor('BAT', 'D5', 1000), led('D5', 'GND')], ['D5 2.2 BT1 R1']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('is small enough behind %s', (_, placed, expected) => {
    expect(voltagesAt(KCOMP, ...placed)).toEqual(expected);
  });

  it.each([
    ['at the gate of a MOSFET', [nineVolts(), ...motor('BAT', 'M', 300)]],
    ['that switches an NPN transistor', [nineVolts(), ['npn', { C: 'K', B: 'D5', E: 'GND' }], pnp({ E: 'BAT', B: 'K', C: 'M' })]],
    ['with the data line of an LED strip', [nineVolts(), terminal({ '1': 'BAT', '2': 'D5', '3': 'GND' }, 1000)]],
    ['at a header nobody knows the inside of', [nineVolts(), ['pin-header', { '1': 'BAT', '2': 'D5' }]]],
    ['at the jack, when the battery is at VIN behind its diode', [nineVolts('VIN'), button('DC_IN', 'D5')]],
    ['behind a regulator without GND', [nineVolts(), ['lm78xx', { IN: 'BAT', OUT: 'D5' }, { regModel: 'LM7805' }]]],
    ['against the direction of a diode', [nineVolts(), ['diode', { A: 'D5', K: 'BAT' }]]],
    ['beside a battery whose minus is open', [nineVolts('D5', 'BACK')]],
    ['that a MOSFET always holds at GND', [nineVolts(), resistor('BAT', 'D5', 10_000), ['nmos', { G: 'G', D: 'D5', S: 'GND' }], resistor('5V', 'G', 10_000)]]
  ] satisfies ReadonlyArray<[string, Placed[]]>)('is none at a pin %s', (_, placed) => {
    expect(voltagesAt(KCOMP, ...placed)).toEqual([]);
  });

  it('counts batteries in series, and the minus may lead over a switch', () => {
    expect(voltagesAt(KCOMP, battery('MID', 'GND', { cells: 3 }), battery('TOP', 'MID', { cells: 3 }), button('TOP', 'D5'))).toEqual(['D5 9.6 BT2 SW1']);
    expect(voltagesAt(KCOMP, battery('MID', 'GND', { cells: 3 }), battery('D5', 'MID', { cells: 3 }))).toEqual(['D5 9.6 BT2 BT2']);
    expect(voltagesAt(KCOMP, nineVolts('D5', 'BACK'), ['switch', { '2': 'BACK', '1': 'GND' }])).toEqual(['D5 9.6 BT1 BT1']);
  });

  it('is the highest one when several arrive, and each pin has its own', () => {
    expect(voltagesAt(KCOMP, battery('LOW', 'GND', { cells: 2 }), nineVolts(), button('LOW', 'D5'), button('BAT', 'D5'), button('OTHER', 'D6'), battery('OTHER', 'GND', { cells: 2 }))).toEqual(['D5 9.6 BT2 SW2', 'D6 3.2 BT3 SW3']);
  });

  it.each([
    ['a button beside the upper resistor of a divider', 'D5 9.6 BT1', [resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000), button('BAT', 'D5')]],
    ['a button and a fuse beside it', 'D5 9.6 BT1', [resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000), button('BAT', 'F'), wire('F', 'D5')]],
    ['two buttons in a row beside it', 'D5 9.6 BT1', [resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000), button('BAT', 'F'), button('F', 'D5')]],
    ['a button beside one of two upper resistors', 'D5 8.7 BT1', [resistor('BAT', 'M', 10_000), resistor('M', 'D5', 1000), resistor('D5', 'GND', 10_000), button('BAT', 'M')]],
    ['two buttons that add up when both are pressed', 'D5 6.4 BT1', [button('BAT', 'A'), resistor('A', 'D5', 10_000), button('BAT', 'B'), resistor('B', 'D5', 9_900), resistor('D5', 'GND', 10_000)]]
  ] satisfies ReadonlyArray<[string, string, Placed[]]>)('finds %s, in whatever order they were drawn (#255)', (_, expected, placed) => {
    const drawn = [[nineVolts(), ...placed], [...[...placed].reverse(), nineVolts()]];
    for (const order of drawn) expect(voltagesAt(KCOMP, ...order)).toEqual([expect.stringMatching(new RegExp(`^${expected} `))]);
  });

  it('names the part that brings it, not the resistor beside that one', () => {
    const divider = [resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000)];
    expect(voltagesAt(KCOMP, nineVolts(), ...divider, button('BAT', 'D5'))).toEqual(['D5 9.6 BT1 SW1']);
    expect(voltagesAt(KCOMP, nineVolts(), button('BAT', 'D5'), ...divider)).toEqual(['D5 9.6 BT1 SW1']);
  });

  it('never passes a slide switch or a relay from one side to the other (#251)', () => {
    const load = resistor('MID', 'GND', 10_000);
    expect(voltagesAt(KCOMP, nineVolts(), ['switch', { '1': 'BAT', '2': 'MID', '3': 'D5' }], load)).toEqual([]);
    expect(voltagesAt(KCOMP, nineVolts(), ['relay', { COM: 'MID', NO: 'BAT', NC: 'D5' }], load)).toEqual([]);
    expect(voltagesAt(KCOMP, nineVolts(), ['switch', { '1': 'BAT', '2': 'D5', '3': 'GND' }])).toEqual(['D5 9.6 BT1 SW1']);
    // The two contacts of a relay in a row close together, one that closes and one that opens never do
    const inRow = (end: string): Placed => ['relay', { COM1: 'BAT', NO1: 'MID', COM2: 'MID', [end]: 'D5' }, { relayModel: 'finder4052' }];
    expect(voltagesAt(KCOMP, nineVolts(), inRow('NO2'))).toEqual(['D5 9.6 BT1 K1']);
    expect(voltagesAt(KCOMP, nineVolts(), inRow('NC2'))).toEqual([]);
  });

  it('counts a second battery that a button joins to the first one', () => {
    expect(voltagesAt(KCOMP, battery('LOW', 'GND', { cells: 3 }), button('LOW', 'D5'), nineVolts(), button('BAT', 'LOW'))).toEqual(['D5 6.4 BT2 SW1']);
  });

  it('tries more switches than fit into one group', () => {
    const inputs = Array.from({ length: 10 }, (_, i): Placed[] => [button('BAT', `N${i}`), resistor(`N${i}`, 'D5', 100_000)]).flat();
    expect(voltagesAt(KCOMP, nineVolts(), ...inputs, resistor('D5', 'GND', 10_000))).toEqual([expect.stringMatching(/^D5 4\.8 BT1 R\d+$/)]);
  });

  it('is what the multimeter shows in the worst position of all switches', () => {
    const rnd = makeRandom(255);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const NETS = ['BAT', 'BAT', 'TOP', 'GND', 'GND', 'D5', 'D5', '5V', 'A', 'B', 'C'];
    let tooHigh = 0;
    for (let i = 0; i < 150; i++) {
      const adapters: Placed[] = [['dc-adapter', { '+': 'BAT', '-': 'GND' }, { volts: 9 }], ['dc-adapter', { '+': 'TOP', '-': pick(['GND', 'BAT']) }, { volts: 12 }]];
      const placed = [...adapters, ...Array.from({ length: 3 + Math.floor(rnd() * 5) }, () => pick(RANDOM_PARTS)(() => pick(NETS)))];
      const switches = placed.filter(([id]) => id in IN_POSITION);
      const measured = Array.from({ length: 2 ** switches.length }, (_, choice) => {
        const wires = placed.flatMap((p) => IN_POSITION[p[0]]?.(p[1], Boolean(choice & (1 << switches.indexOf(p)))) ?? [p]).filter(([, pins]) => new Set(Object.values(pins)).size > 1);
        return measureCircuit(KCOMP, circuitOf(...wires)).nets.get('NET_D5')?.voltageV ?? 0;
      });
      const highest = Math.max(0, ...measured);
      const [found] = listPinVoltages(KCOMP, circuitOf(...placed));
      expect(Math.abs((found?.volts ?? 0) - highest), JSON.stringify(placed)).toBeLessThan(0.1 + 0.02 * highest);
      if (highest > pinLimitV(KCOMP)) tooHigh++;
    }
    expect(tooHigh).toBeGreaterThan(40);
    expect(tooHigh).toBeLessThan(110);
  });

  it('comes from a rail of the board or from a regulator, not from the battery before them', () => {
    expect(voltagesAt(ESP32, button('5V', 'D5'), resistor('D5', 'GND', 10_000))).toEqual(['D5 5 5V SW1']);
    expect(voltagesAt(ESP32, resistor('5V', 'D5', 10_000), resistor('D5', 'GND', 10_000), button('5V', 'D5'))).toEqual(['D5 5 5V SW1']);
    expect(voltagesAt(ESP32, nineVolts(), ['lm78xx', { IN: 'BAT', OUT: 'OUT', GND: 'GND' }, { regModel: 'LM7805' }], button('OUT', 'D5'))).toEqual(['D5 5 U1 SW1']);
    expect(voltagesAt(KCOMP, battery('BAT', 'GND', { cells: 4 }), ['diode', { A: 'BAT', K: '5V' }], button('5V', 'D5'))).toEqual(['D5 5 5V SW1']);
    expect(voltagesAt(KCOMP, battery('5V', 'GND', { cells: 4 }), button('5V', 'D5'))).toEqual(['D5 5 5V SW1']);
  });

  it('none without a circuit, and none for one that was drawn for another board', () => {
    expect(listPinVoltages(KCOMP, null)).toEqual([]);
    expect(listPinVoltages(ESP32, circuitOf(nineVolts('D5')))).toEqual([]);
  });

  it('may be 0.3 V above the supply of the chip: the rail of a board suits its own pins, and 5 V only a 5 V board', () => {
    expect([pinLimitV(KCOMP), pinLimitV(ESP32)].map((v) => v.toFixed(1))).toEqual(['5.3', '3.6']);
    const tooHigh = listBoards().map((board) => [board.id, [...listRailVoltages(board)].filter(([, volts]) => volts > pinLimitV(board)).map(([id]) => id)]);
    expect(Object.fromEntries(tooHigh)).toEqual({ 'kcomp-v2': [], tinyarcbuddy: [], 'esp32-s3-devkit': ['NET_5V'] });
  });
});

describe('the voltage behind a regulator (#257)', () => {
  /** The highest voltage at `D5`, which a button joins to the output `OUT`. */
  const behind = (...placed: ReadonlyArray<Placed>): string[] => voltagesAt(KCOMP, ...placed, button('OUT', 'D5')).map((found) => found.replace(/ SW\d+$/, ''));

  it.each([
    ['too little, by 2 V less than what arrives', [fourAA(), regulator('LM7812', 'BAT', 'OUT')], ['D5 4.4 U1']],
    ['enough', [battery('BAT', 'GND', { cells: 10 }), regulator('LM7812', 'BAT', 'OUT')], ['D5 12 U1']],
    ['5 V of the board', [regulator('LM7809', '5V', 'OUT')], ['D5 3 U1']],
    ['a divider', [nineVolts(), resistor('BAT', 'IN', 1000), resistor('IN', 'GND', 1000), regulator('LM7809', 'IN', 'OUT')], ['D5 2.8 U1']],
    ['the stronger one of two batteries at a switch', [fourAA(), nineVolts('HIGH'), ['switch', { '1': 'BAT', '2': 'IN', '3': 'HIGH' }], regulator('LM7812', 'IN', 'OUT')], ['D5 7.6 U1']],
    ['another regulator', [battery('BAT', 'GND', { cells: 10 }), regulator('LM7809', 'BAT', 'MID'), regulator('LM7812', 'MID', 'OUT')], ['D5 7 U2']],
    ['another one, drawn the other way round', [regulator('LM7812', 'MID', 'OUT'), regulator('LM7809', 'BAT', 'MID'), battery('BAT', 'GND', { cells: 10 })], ['D5 7 U1']],
    ['another one, with a fuse and a connector in between', [battery('BAT', 'GND', { cells: 10 }), regulator('LM7809', 'BAT', 'F'), wire('F', 'MID'), terminal({ '1': 'MID', '2': 'GND' }), regulator('LM7812', 'MID', 'OUT')], ['D5 7 U2']],
    ['two others in a row', [regulator('LM7805', 'N', 'OUT'), regulator('LM7809', 'M', 'N'), regulator('LM7812', 'BAT', 'M'), nineVolts()], ['D5 3.6 U1']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('follows from its input: %s', (_, placed, expected) => {
    expect(behind(...placed)).toEqual(expected);
  });

  it.each([
    ['at VIN', [regulator('LM7812', 'VIN', 'OUT')]],
    ['at the jack of the board', [regulator('LM7812', 'DC_IN', 'OUT')]],
    ['at VIN, with a diode that protects the regulator', [regulator('LM7812', 'VIN', 'OUT'), ['diode', { A: 'OUT', K: 'VIN' }]]],
    ['at a connector, behind a switch', [terminal({ '1': 'X', '2': 'GND' }), ['switch', { '2': 'X', '1': 'IN' }], regulator('LM7812', 'IN', 'OUT')]],
    ['at a connector that has a pull-up', [terminal({ '1': 'IN', '2': 'GND' }), resistor('5V', 'IN', 10_000), regulator('LM7812', 'IN', 'OUT')]],
    ['at an LM317', [regulator('LM7812', 'IN', 'OUT'), nineVolts(), ['lm317', { IN: 'BAT', OUT: 'IN', ADJ: 'GND' }]]],
    ['at a connector beside a weak battery, each behind a diode', [fourAA(), ['diode', { A: 'BAT', K: 'IN' }], terminal({ '1': 'X', '2': 'GND' }), ['diode', { A: 'X', K: 'IN' }], regulator('LM7812', 'IN', 'OUT')]],
    ['at VIN, when a switch changes over from a weak battery', [fourAA(), ['switch', { '1': 'BAT', '2': 'IN', '3': 'VIN' }], regulator('LM7812', 'IN', 'OUT')]]
  ] satisfies ReadonlyArray<[string, Placed[]]>)('is the full one when nobody knows what comes in %s', (_, placed) => {
    expect(behind(...placed)).toEqual(['D5 12 U1']);
  });

  it.each([
    ['as battery at VIN', 'D5 4.4 U1', [fourAA('VIN'), regulator('LM7812', 'VIN', 'OUT')]],
    ['as adapter at the jack, and the regulator hangs on VIN', 'D5 6.2 U1', [['dc-adapter', { '+': 'DC_IN', '-': 'GND' }, { volts: 9 }], regulator('LM7812', 'VIN', 'OUT')]],
    ['as battery beside a connector', 'D5 4.4 U1', [fourAA(), ['switch', { '2': 'BAT', '1': 'IN' }], terminal({ '1': 'IN', '2': 'GND' }), regulator('LM7812', 'IN', 'OUT')]],
    ['as 5 V of the board beside a connector', 'D5 3 U1', [wire('5V', 'IN'), terminal({ '1': 'IN', '2': 'GND' }), regulator('LM7809', 'IN', 'OUT')]],
    ['as battery beside a motor', 'D5 4.4 U1', [fourAA(), terminal({ '1': 'BAT', '2': 'M' }, 300), regulator('LM7812', 'BAT', 'OUT')]]
  ] satisfies ReadonlyArray<[string, string, Placed[]]>)('counts what is drawn %s', (_, expected, placed) => {
    expect(behind(...placed)).toEqual([expected]);
  });

  it.each([
    ['whose battery has an open minus', [nineVolts('BAT', 'BACK'), regulator('LM7805', 'BAT', 'OUT')]],
    ['with only a motor at its input', [terminal({ '1': 'IN', '2': 'GND' }, 300), regulator('LM7805', 'IN', 'OUT')]],
    ['that would have to feed itself', [regulator('LM7805', 'IN', 'OUT'), button('OUT', 'IN')]],
    ['whose ground pin is lifted', [nineVolts(), regulator('LM7805', 'BAT', 'OUT', 'G'), resistor('G', 'GND', 100)]],
    ['that gets less than it needs for itself', [battery('BAT', 'GND', { cells: 1 }), regulator('LM7805', 'BAT', 'OUT')]]
  ] satisfies ReadonlyArray<[string, Placed[]]>)('is none behind one %s', (_, placed) => {
    expect(behind(...placed)).toEqual([]);
  });

  it('is that of a stronger battery which a button joins to the output', () => {
    expect(behind(fourAA(), regulator('LM7805', 'BAT', 'OUT'), nineVolts('HIGH'), button('HIGH', 'OUT'))).toEqual(['D5 9.6 BT2']);
  });

  it('is 2 V less than what a pin would get at the input, whatever is drawn there', () => {
    const dice = createDice(257);
    const NETS = ['BAT', 'BAT', 'GND', 'D5', 'D5', '5V', 'A', 'B', 'C'];
    let limited = 0;
    for (let i = 0; i < 100; i++) {
      const drawn = [nineVolts(), ...Array.from({ length: 2 + dice.below(4) }, () => dice.pick(RANDOM_PARTS)!(() => dice.pick(NETS)!))];
      const atInput = listPinVoltages(KCOMP, circuitOf(...drawn))[0]?.volts ?? 0;
      const moved = drawn.map(([id, pins, params]): Placed => [id, Object.fromEntries(Object.entries(pins).map(([pin, net]) => [pin, net === 'D5' ? 'IN' : net])), params]);
      const [found] = listPinVoltages(KCOMP, circuitOf(...moved, regulator('LM7805', 'IN', 'D5')));
      const expected = Math.min(5, atInput - 2);
      expect(found?.volts ?? 0, JSON.stringify(drawn)).toBeCloseTo(expected < 0.1 ? 0 : expected, 2);
      if (expected > 0.1 && expected < 5) limited++;
    }
    expect(limited).toBeGreaterThan(10);
  });
});

describe('the warning', () => {
  it('names the pin, the battery and both voltages, and is critical', () => {
    expect(warningsIn('kcomp-v2', circuitOf(nineVolts(), button('BAT', 'D5')))).toMatchObject([{
      critical: true,
      text: 'Pin D5 is made for 5 V, but up to 9.6 V arrive there from BT1 (6× AA). That can damage the chip. Switch a higher voltage with an NPN transistor or an N-MOSFET, and measure it through a voltage divider.'
    }]);
    const [atRail] = warningsIn('esp32-s3-devkit', circuitOf(button('5V', 'D5')));
    expect(atRail.text).toMatch(/^Pin D5 is made for 3\.3 V, but up to 5\.0 V arrive there from 5V\. .* Wire buttons and pull-ups to 3\.3 V/);
    const [regulated] = warningsIn('esp32-s3-devkit', circuitOf(nineVolts(), ['lm78xx', { IN: 'BAT', OUT: 'D5', GND: 'GND' }, { regModel: 'LM7805' }]));
    expect(regulated.text).toContain('5.0 V arrive there from U1 (LM7805)');
    const [weak] = warningsIn('esp32-s3-devkit', circuitOf(fourAA(), regulator('LM7805', 'BAT', 'D5')));
    expect(weak.text).toContain('4.4 V arrive there from U1 (LM7805)');
  });

  it('is silent for what the pin is made for, and for a divider that suits', () => {
    expect(warningsIn('kcomp-v2', circuitOf(button('5V', 'D5'), battery('BAT', 'GND', { cells: 3 }), button('BAT', 'D6')))).toEqual([]);
    expect(warningsIn('kcomp-v2', circuitOf(nineVolts(), resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000)))).toEqual([]);
    expect(warningsIn('kcomp-v2', circuitOf(fourAA(), regulator('LM7812', 'BAT', 'OUT'), button('OUT', 'D5'), regulator('LM7809', '5V', 'X'), button('X', 'D6')))).toEqual([]);
    expect(warningsIn('kcomp-v2', circuitOf(['dc-adapter', { '+': 'BAT', '-': 'GND' }, { volts: 6 }], button('BAT', 'D5')))).toHaveLength(1);
  });

  it('stands among the warnings of the project and leads to the pin and the part there', () => {
    const drawn = circuitOf(nineVolts(), button('BAT', 'M'));
    const part = drawn.parts[1];
    const circuit = assignPartPinNet(drawn, KCOMP, part.id, '2', { kind: 'board-pin', boardPinId: 'D5' });
    const warning = deriveWorkspace(designWith(KCOMP.id, { circuit })).warnings.find((w) => w.text.startsWith('Pin D5 is made for 5 V'))!;
    expect(warning.target).toEqual({ pinId: 'D5', circuitPartId: part.id, panIfOffscreen: true });
  });

  it('leaves the divider of a battery measurement to SUP-09, but not another battery at the same pin', () => {
    const lead: Placed[] = [nineVolts('VIN'), resistor('VIN', 'M', 10_000), resistor('M', 'GND', 15_000)];
    const measured = (...placed: Placed[]): string[] => {
      const drawn = circuitOf(...lead, ...placed);
      const ends = drawn.parts.flatMap((part) => Object.entries(part.pinNets).filter(([, net]) => net === 'NET_M').map(([pinId]) => [part.id, pinId] as const));
      const circuit = ends.reduce((doc, [partId, pinId]) => assignPartPinNet(doc, KCOMP, partId, pinId, { kind: 'board-pin', boardPinId: 'A0' }), drawn);
      return deriveWorkspace(designWith(KCOMP.id, { circuit })).warnings.filter((w) => /A0/.test(w.text)).map((w) => w.text.split(' from ')[0]);
    };
    expect(measured()).toEqual([expect.stringMatching(/^A full battery puts 5\.76 V on/)]);
    expect(measured(['dc-adapter', { '+': 'X', '-': 'GND' }, { volts: 12 }], button('X', 'M'))).toContain('Pin A0 is made for 5 V, but up to 12.0 V arrive there');
  });
});
