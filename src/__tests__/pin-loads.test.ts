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
import type { BoardProfile, WarningItem } from '../types';
import { designWith, warningsOf } from './helpers/design';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';

const BOARD = BOARDS['kcomp-v2'];

/** `D5: J1 J2 = 50`: the pin, the connectors whose loads it carries, and their current. */
const pinLoads = (...placed: ReadonlyArray<Placed>): string[] =>
  listPinLoads(BOARD, circuitOf(...placed)).map(({ net, parts, currentMa }) => `${net.label}: ${parts.map((p) => p.refDes).join(' ')} = ${currentMa}`);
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
    ['home over a button', [terminal({ '1': 'D5', '2': 'M' }, 300), ['button', { '1': 'M', '2': 'GND' }]], ['D5: J1 = 300']],
    ['at a pin that also stands on a header', [['pin-header', { '1': 'D5', '2': 'GND' }], terminal({ '1': 'D5', '2': 'GND' }, 300)], ['D5: J2 = 300']],
    ['through a transistor that another pin switches', [terminal({ '1': 'D6', '2': 'M' }, 300), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], ['D6: J1 = 300']]
  ] satisfies ReadonlyArray<[string, Placed[], string[]]>)('%s', (_, placed, expected) => {
    expect(pinLoads(...placed)).toEqual(expected);
  });

  it('several loads at one pin add up, each pin on its own', () => {
    expect(pinLoads(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': 'D6', '2': 'GND' }, 15), terminal({ '1': '5V', '2': 'D5' }, 30)))
      .toEqual(['D5: J1 J3 = 50', 'D6: J2 = 15']);
  });

  it('says which of them the pin feeds itself', () => {
    const [pin] = listPinLoads(BOARD, circuitOf(terminal({ '1': 'D5', '2': 'GND' }, 20), terminal({ '1': '5V', '2': 'D5' }, 30)));
    expect([pin.parts, pin.fed].map((parts) => parts.map((p) => p.refDes))).toEqual([['J1', 'J2'], ['J1']]);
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

  it.each([['kcomp-v2', 40], ['esp32-s3-devkit', 20]])('%s: silent up to %i mA', (boardId, max) => {
    expect(warningsAt(boardId, terminal({ '1': 'D5', '2': 'GND' }, max))).toEqual([]);
    expect(warningsAt(boardId, terminal({ '1': 'D5', '2': 'GND' }, max + 1))).toHaveLength(1);
  });

  it('is silent for a board that does not say what its pins carry', () => {
    const { pinMaxMa, ...mcu } = BOARD.mcu;
    const board: BoardProfile = { ...BOARD, mcu };
    const design = designWith(BOARD.id, { circuit: circuitOf(terminal({ '1': 'D5', '2': 'GND' }, 300)) });
    const facts = { ...deriveWorkspace(design), design, driverPack: null, pinLoads: listPinLoads(board, design.circuit) };
    expect(facts.pinLoads).toHaveLength(1);
    expect(pinCurrentRule.evaluate({ ...facts, board })).toEqual([]);
    expect(pinCurrentRule.evaluate(facts)[0].text).toContain(`${pinMaxMa} mA`);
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
