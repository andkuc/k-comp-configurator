// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #250 A motor or a lamp straight at a signal pin: the pin carries its whole current, and that can damage the chip
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { assignPartPinNet } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { pinCurrentRule } from '../core/hardware';
import { listPinLoads } from '../core/power';
import { setLocale } from '../i18n/index';
import type { WarningItem } from '../types';
import { designWith, warningsOf } from './helpers/design';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];

/** `D5: J1 J2 = 50`: the pin, the connectors whose loads it carries at the same time, and their current. */
const pinLoads = (...placed: ReadonlyArray<Placed>): string[] =>
  listPinLoads(BOARD, circuitOf(...placed)).map(({ net, peak, currentMa }) => `${net.label}: ${peak.map((p) => p.refDes).join(' ')} = ${currentMa}`);
const warningsAt = (boardId: string, ...placed: ReadonlyArray<Placed>): WarningItem[] =>
  warningsOf(designWith(boardId, { circuit: { ...circuitOf(...placed), boardId } }), [pinCurrentRule]);

beforeEach(() => setLocale('en'));

describe('the pins a load hangs on', () => {
  it.each([
    ['switched to HIGH, home to GND', [terminal({ '1': 'D5', '2': 'GND' }, 300)], ['D5: J1 = 300']],
    ['switched to LOW, from 5 V', [terminal({ '1': '5V', '2': 'D5' }, 300)], ['D5: J1 = 300']],
    ['switched to LOW, from a battery', [battery('BAT', 'BACK'), terminal({ '1': 'BAT', '2': 'D5' }, 300)], ['D5: J1 = 300']],
    ['switched to LOW, from a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), terminal({ '1': 'IN', '2': 'D5' }, 300)], ['D5: J2 = 300']],
    ['home to the minus of a battery', [battery('BAT', 'BACK'), terminal({ '1': 'D5', '2': 'BACK' }, 300)], ['D5: J1 = 300']],
    ['between two pins', [terminal({ '1': 'D5', '2': 'D6' }, 300)], ['D5: J1 = 300', 'D6: J1 = 300']],
    ['behind a button and a small resistor', [['button', { '1': 'D5', '2': 'S' }], resistor('S', 'M', 10), terminal({ '1': 'M', '2': 'GND' }, 60)], ['D5: J1 = 60']],
    ['behind a button to another pin', [['button', { '1': 'D5', '2': 'D6' }], terminal({ '1': 'D6', '2': 'GND' }, 60)], ['D5: J1 = 60', 'D6: J1 = 60']],
    ['home over a button', [terminal({ '1': 'D5', '2': 'M' }, 300), ['button', { '1': 'M', '2': 'GND' }]], ['D5: J1 = 300']],
    ['at a pin that also stands on a header', [['pin-header', { '1': 'D5', '2': 'GND' }], terminal({ '1': 'D5', '2': 'GND' }, 300)], ['D5: J2 = 300']],
    ['through a transistor that another pin switches', [terminal({ '1': 'D6', '2': 'M' }, 300), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], ['D6: J1 = 300']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('%s', (_, placed, expected) => {
    expect(pinLoads(...placed)).toEqual(expected);
  });

  it('several loads at one pin add up, each pin on its own', () => {
    expect(pinLoads(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': 'D6', '2': 'GND' }, 15), terminal({ '1': 'D5', '2': 'GND' }, 30)))
      .toEqual(['D5: J1 J3 = 50', 'D6: J2 = 15']);
  });

  it.each([
    ['HIGH and LOW, more at HIGH', [terminal({ '1': 'D5', '2': 'GND' }, 30), terminal({ '1': '5V', '2': 'D5' }, 20)], ['D5: J1 = 30']],
    ['HIGH and LOW, more at LOW', [terminal({ '1': 'D5', '2': 'GND' }, 30), terminal({ '1': '5V', '2': 'D5' }, 20), terminal({ '1': '5V', '2': 'D5' }, 25)], ['D5: J2 J3 = 45']],
    ['LOW from a battery', [battery('BAT'), terminal({ '1': 'BAT', '2': 'D5' }, 30), terminal({ '1': 'D5', '2': 'GND' }, 20)], ['D5: J1 = 30']],
    ['at the two sides of a relay', [relay('D5', 'A', 'B'), terminal({ '1': 'A', '2': 'GND' }, 30), terminal({ '1': 'B', '2': 'GND' }, 20)], ['D5: J1 = 30']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('two that never run at the same time do not add up: %s (#256)', (_, placed, expected) => {
    expect(pinLoads(...placed)).toEqual(expected);
  });

  it('a load between two pins runs with those at HIGH and with those at LOW', () => {
    const between = terminal({ '1': 'D5', '2': 'D6' }, 25);
    expect(pinLoads(between, terminal({ '1': 'D5', '2': 'GND' }, 20))).toEqual(['D5: J1 J2 = 45', 'D6: J1 = 25']);
    expect(pinLoads(between, terminal({ '1': '5V', '2': 'D5' }, 20))).toEqual(['D5: J1 J2 = 45', 'D6: J1 = 25']);
    expect(pinLoads(between, terminal({ '1': '5V', '2': 'D5' }, 20), terminal({ '1': 'D5', '2': 'GND' }, 15))).toEqual(['D5: J1 J2 = 45', 'D6: J1 = 25']);
  });

  it('knows every load at the pin, also those that do not run with the others', () => {
    const [pin] = listPinLoads(BOARD, circuitOf(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': '5V', '2': 'D5' }, 30)));
    expect(pin.loads.map(({ part, runs }) => `${part.refDes} at ${runs.map((run) => run.get('NET_D5')).join()}`)).toEqual(['J1 at 1', 'J2 at 0']);
  });

  it('with more switches than it can try, all loads count: rather too much than too little', () => {
    const sides = (count: number): Placed[] => Array.from({ length: count }, (_, i): Placed[] =>
      [['switch', { '2': 'D5', '1': `A${i}`, '3': `B${i}` }], terminal({ '1': `A${i}`, '2': 'GND' }, 1), terminal({ '1': `B${i}`, '2': 'GND' }, 2)]).flat();
    expect([10, 11].map((count) => listPinLoads(BOARD, circuitOf(...sides(count)))[0].currentMa)).toEqual([20, 33]);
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
});

describe('the warning', () => {
  it('names the pin, the connectors and both currents, and is critical', () => {
    expect(warningsAt(BOARD.id, terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': 'D5', '2': 'GND' }, 30))).toMatchObject([{
      critical: true,
      text: 'Pin D5 carries 40 mA at most, but the load at J1, J2 draws up to 50 mA through it. That can damage the chip. Let a transistor switch the load, then the pin only controls it.'
    }]);
  });

  it('names only what runs at the same time, and is silent when that is little enough (#256)', () => {
    const [low] = warningsAt(BOARD.id, terminal({ '1': 'D5', '2': 'GND' }, 25), terminal({ '1': '5V', '2': 'D5' }, 60));
    expect(low.text).toContain('the load at J2 draws up to 60 mA');
    expect(low.target).toMatchObject({ circuitPartId: expect.stringContaining('_j2_') });
    expect(warningsAt(BOARD.id, terminal({ '1': 'D5', '2': 'GND' }, 25), terminal({ '1': '5V', '2': 'D5' }, 25))).toEqual([]);
    expect(warningsAt('esp32-s3-devkit', terminal({ '1': 'D5', '2': 'GND' }, 15), terminal({ '1': '5V', '2': 'D5' }, 15))).toEqual([]);
  });

  it.each([['kcomp-v2', 40], ['tinyarcbuddy', 40], ['esp32-s3-devkit', 20]])('%s: silent up to %i mA', (boardId, max) => {
    expect(warningsAt(boardId, terminal({ '1': 'D5', '2': 'GND' }, max))).toEqual([]);
    expect(warningsAt(boardId, terminal({ '1': 'D5', '2': 'GND' }, max + 1))).toHaveLength(1);
  });

  it('stands among the warnings of the project and leads to the pin and the connector', () => {
    const drawn = circuitOf(terminal({ '1': 'M', '2': 'GND' }, 300));
    const [connector] = drawn.parts;
    const circuit = assignPartPinNet(drawn, BOARD, connector.id, '1', { kind: 'board-pin', boardPinId: 'D5' });
    const warning = deriveWorkspace(designWith(BOARD.id, { circuit })).warnings.find((w) => w.text.includes('Let a transistor'))!;
    expect(warning.text).toMatch(/^Pin D5 carries 40 mA at most, but the load at J1 draws up to 300 mA/);
    expect(warning.target).toEqual({ pinId: 'D5', circuitPartId: connector.id, panIfOffscreen: true });
  });
});
