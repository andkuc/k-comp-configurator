// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #253 More voltage at a signal pin than the chip is made for: from a battery, an adapter, a regulator, or 5 V on a 3.3 V board
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { listRailVoltages } from '../core/board-nets';
import { assignPartPinNet } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { pinVoltageRule } from '../core/hardware';
import { listPinVoltages, pinLimitV } from '../core/power';
import { setLocale } from '../i18n/index';
import type { CircuitDocument, WarningItem } from '../types';
import { designWith, warningsOf } from './helpers/design';
import { battery, circuitOf, motor, resistor, terminal, type Pins, type Placed } from './helpers/load-circuits';

const KCOMP = BOARDS['kcomp-v2'];
const ESP32 = BOARDS['esp32-s3-devkit'];

/** 6 AA cells: 9 V, and 9.6 V when they are new. */
const nineVolts = (plus = 'BAT', minus = 'GND'): Placed => battery(plus, minus, { cells: 6 });
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const led = (anode: string, cathode: string): Placed => ['led', { A: anode, K: cathode }];
const pot = (a: string, wiper: string, b: string): Placed => ['potentiometer', { '1': a, '2': wiper, '3': b }, { resistanceOhm: 10_000 }];
const pnp = (pins: Pins): Placed => ['pnp', pins];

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
    ['a divider with two resistors below', [nineVolts(), resistor('BAT', 'D5', 10_000), resistor('D5', 'N', 4700), resistor('N', 'GND', 4700)], ['D5 4.7 BT1 R1']],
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
    ['beside a battery whose minus is open', [nineVolts('D5', 'BACK')]]
  ] satisfies ReadonlyArray<[string, Placed[]]>)('is none at a pin %s', (_, placed) => {
    expect(voltagesAt(KCOMP, ...placed)).toEqual([]);
  });

  it('counts batteries in series, and the minus may lead over a switch', () => {
    expect(voltagesAt(KCOMP, battery('MID', 'GND', { cells: 3 }), battery('TOP', 'MID', { cells: 3 }), button('TOP', 'D5'))).toEqual(['D5 9.6 BT2 SW1']);
    expect(voltagesAt(KCOMP, battery('MID', 'GND', { cells: 3 }), battery('D5', 'MID', { cells: 3 }))).toEqual(['D5 9.6 BT2 BT2']);
    expect(voltagesAt(KCOMP, nineVolts('D5', 'BACK'), ['switch', { '2': 'BACK', '1': 'GND' }])).toEqual(['D5 9.6 BT1 BT1']);
  });

  it('is the highest one when several arrive, and each pin has its own', () => {
    expect(voltagesAt(KCOMP, battery('LOW', 'GND', { cells: 2 }), nineVolts(), button('LOW', 'D5'), button('BAT', 'D5'), button('LOW', 'D6'))).toEqual(['D5 9.6 BT2 SW2', 'D6 3.2 BT1 SW3']);
  });

  it('comes from a rail of the board or from a regulator, not from the battery before them', () => {
    expect(voltagesAt(ESP32, button('5V', 'D5'), resistor('D5', 'GND', 10_000))).toEqual(['D5 5 5V SW1']);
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
  });

  it('is silent for what the pin is made for, and for a divider that suits', () => {
    expect(warningsIn('kcomp-v2', circuitOf(button('5V', 'D5'), battery('BAT', 'GND', { cells: 3 }), button('BAT', 'D6')))).toEqual([]);
    expect(warningsIn('kcomp-v2', circuitOf(nineVolts(), resistor('BAT', 'D5', 10_000), resistor('D5', 'GND', 10_000)))).toEqual([]);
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
