// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #250 A motor or a lamp straight at a signal pin: its current belongs to the board, or goes home over the pin
import { expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { listPinLoads } from '../core/power/pin-loads';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];

/** `D5: J1 J2`: the pin, and the connectors whose loads it carries. */
const pinLoads = (...placed: ReadonlyArray<Placed>): string[] =>
  listPinLoads(BOARD, circuitOf(...placed)).map(({ net, loads }) => `${net.label}: ${loads.map(({ part }) => part.refDes).join(' ')}`);

it.each([
  ['switched to HIGH, home to GND', [terminal({ '1': 'D5', '2': 'GND' }, 300)], ['D5: J1']],
  ['switched to LOW, from 5 V', [terminal({ '1': '5V', '2': 'D5' }, 300)], ['D5: J1']],
  ['switched to LOW, from a battery', [battery('BAT', 'BACK'), terminal({ '1': 'BAT', '2': 'D5' }, 300)], ['D5: J1']],
  ['switched to LOW, from a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), terminal({ '1': 'IN', '2': 'D5' }, 300)], ['D5: J2']],
  ['home to the minus of a battery', [battery('BAT', 'BACK'), terminal({ '1': 'D5', '2': 'BACK' }, 300)], ['D5: J1']],
  ['between two pins', [terminal({ '1': 'D5', '2': 'D6' }, 300)], ['D5: J1', 'D6: J1']],
  ['behind a button and a small resistor', [['button', { '1': 'D5', '2': 'S' }], resistor('S', 'M', 10), terminal({ '1': 'M', '2': 'GND' }, 60)], ['D5: J1']],
  ['behind a button to another pin', [['button', { '1': 'D5', '2': 'D6' }], terminal({ '1': 'D6', '2': 'GND' }, 60)], ['D5: J1', 'D6: J1']],
  ['home over a button', [terminal({ '1': 'D5', '2': 'M' }, 300), ['button', { '1': 'M', '2': 'GND' }]], ['D5: J1']],
  ['at a pin that also stands on a header', [['pin-header', { '1': 'D5', '2': 'GND' }], terminal({ '1': 'D5', '2': 'GND' }, 300)], ['D5: J2']],
  ['through a transistor that another pin switches', [terminal({ '1': 'D6', '2': 'M' }, 300), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], ['D6: J1']]
] satisfies ReadonlyArray<[string, Placed[], string[]]>)('%s', (_, placed, expected) => {
  expect(pinLoads(...placed)).toEqual(expected);
});

it('each pin has its own loads, and one between two pins counts at both', () => {
  expect(pinLoads(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': 'D6', '2': 'GND' }, 15), terminal({ '1': 'D5', '2': 'D6' }, 30))).toEqual(['D5: J1 J3', 'D6: J2 J3']);
});

it('knows every load at the pin, also those that do not run with the others', () => {
  const [pin] = listPinLoads(BOARD, circuitOf(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': '5V', '2': 'D5' }, 30)));
  expect(pin.loads.map(({ part, runs }) => `${part.refDes} at ${runs.map((run) => run.get('NET_D5')).join()}`)).toEqual(['J1 at 1', 'J2 at 0']);
});

it.each([
  ['a motor behind a transistor', motor('5V', 'M', 1500)],
  ['a motor behind a relay', [relay('5V', 'M'), terminal({ '1': 'M', '2': 'GND' }, 1500)]],
  ['a pin that measures at a shunt', [battery('BAT'), terminal({ '1': 'BAT', '2': 'M' }, 1500), ['nmos', { G: 'D5', D: 'M', S: 'D6' }], resistor('D6', 'GND', 0.1)]],
  ['the data line of an LED strip', [terminal({ '1': '5V', '2': 'D5', '3': 'GND' }, 1500)]],
  ['the same with a power supply at another connector', [terminal({ '1': 'IN', '2': 'GND' }), terminal({ '1': 'IN', '2': 'D5', '3': 'GND' }, 1500)]],
  ['a header without a load', [['pin-header', { '1': 'D5', '2': 'GND' }]]],
  ['a load that is not connected any further', [terminal({ '1': 'D5', '2': 'M' }, 1500)]],
  ['a load behind a large resistor', [resistor('D5', 'M', 10_000), terminal({ '1': 'M', '2': 'GND' }, 1500)]]
] satisfies ReadonlyArray<[string, Placed[]]>)('none: %s', (_, placed) => {
  expect(pinLoads(...placed)).toEqual([]);
});

it('none without a circuit, and none for one that was drawn for another board', () => {
  expect(listPinLoads(BOARD, null)).toEqual([]);
  expect(listPinLoads(BOARDS['esp32-s3-devkit'], circuitOf(terminal({ '1': 'D5', '2': 'GND' }, 300)))).toEqual([]);
});
