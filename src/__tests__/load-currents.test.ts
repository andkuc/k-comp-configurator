// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #234 #258 #261 The current of the board and of a motor or a lamp at a connector: which nets carry it, and what the Shield does with that
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { resolveBoardNet } from '../core/board-nets';
import { addDiscretePart, createEmptyCircuit, listLoadCurrents, syncHardwareAndCircuitToShield, updateDiscretePartParams } from '../core/circuit';
import { analyzeIpc2221Traces, getDefaultTraceWidthForNet } from '../core/shield';
import { setLocale } from '../i18n/index';
import { settingsStore } from '../store';
import { dropDerived } from '../store/derived';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument, CircuitPartInstance, ShieldDocument, ShieldNetDef, SupplyLoad } from '../types';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { battery, circuitOf, motor, relay, resistor, terminal, type Pins, type Placed } from './helpers/load-circuits';
import { derive, state, useBoard } from './helpers/project-state';

const BOARD = BOARDS['kcomp-v2'];
/** With a board that draws `boardMa`. */
const currentsOf = (boardMa: number, placed: ReadonlyArray<Placed>, modules: ReadonlyArray<SupplyLoad> = [], board: BoardProfile = BOARD): Record<string, number> =>
  Object.fromEntries([...listLoadCurrents(board, circuitOf(...placed), boardMa, modules)].map(([net, ma]) => [net.slice(4), ma]));
/** The loads alone. */
const currents = (...placed: ReadonlyArray<Placed>): Record<string, number> => currentsOf(0, placed);
const servoAt = (net: string, stallMa: number): SupplyLoad => ({ netId: `NET_${net}`, groundNets: ['NET_GND'], currentMa: 10, stallMa } as unknown as SupplyLoad);
const slide = (first: string, middle: string, second: string): Placed => ['switch', { '1': first, '2': middle, '3': second }];
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (from: string, to: string): Placed => ['diode', { A: from, K: to }];
/** Two transistors that join `out` with plus or with `minus`, and the load of 400 mA there. */
const bridge = (minus: string): Placed[] => [['pnp', { B: 'D5', E: 'VMOT', C: 'A' }], ['npn', { B: 'D6', C: 'A', E: minus }], terminal({ '1': 'A', '2': minus }, 400)];

describe('the nets on the way of a load', () => {
  it('a motor at a MOSFET: from the battery through switch and fuse to the terminal, and the drain', () => {
    const lead: Placed[] = [battery('BAT'), ['switch', { '1': 'BAT', '2': 'SW' }], ['fuse', { '1': 'SW', '2': 'VMOT' }]];
    const gate: Placed[] = [resistor('D5', 'G', 220), resistor('G', 'GND', 10_000)];
    expect(currents(...lead, ...gate, ...motor('VMOT', 'M', 1500))).toEqual({ BAT: 1500, SW: 1500, VMOT: 1500, M: 1500 });
  });

  it('two motors: the common nets carry both, each drain only its own', () => {
    expect(currents(battery('BAT'), ['switch', { '1': 'BAT', '2': 'VMOT' }], ...motor('VMOT', 'M1', 1500), ...motor('VMOT', 'M2', 700)))
      .toEqual({ BAT: 2200, VMOT: 2200, M1: 1500, M2: 700 });
  });

  it.each([
    ['a power supply at a connector', [terminal({ '1': 'IN', '2': 'GND' }), relay('IN', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800)], { IN: 800, OUT: 800 }],
    ['a circuit of its own without GND', [terminal({ '1': 'IN', '2': 'BACK' }), relay('IN', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 800)], { IN: 800, OUT: 800, BACK: 800 }],
    ['a battery with its own minus', [battery('BAT', 'BACK'), relay('BAT', 'OUT'), terminal({ '1': 'OUT', '2': 'BACK' }, 800)], { BAT: 800, OUT: 800, BACK: 800 }],
    ['5V of the board, behind a switch', [['switch', { '1': '5V', '2': 'VM' }], ...motor('VM', 'M', 300)], { VM: 300, M: 300 }],
    ['the same terminal', [terminal({ '1': 'IN', '2': 'GND', '3': 'IN', '4': 'M' }, 900), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], { IN: 900, M: 900 }],
    ['outside, only the minus of the motor is here', [terminal({ '1': 'M', '2': 'GND' }, 900), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], { M: 900 }],
    ['outside, and its plus is here for the diode only', motor('IN', 'M', 900), { M: 900 }]
  ] satisfies ReadonlyArray<[string, Placed[], Record<string, number>]>)('fed from %s', (_, placed, expected) => {
    expect(currents(...placed)).toEqual(expected);
  });

  it('another load without a value does not end the way', () => {
    expect(currents(terminal({ '1': 'IN', '2': 'GND' }), ['fuse', { '1': 'IN', '2': 'VMOT' }], ...motor('VMOT', 'M1', 1500), ...motor('VMOT', 'M2', 0)))
      .toEqual({ IN: 1500, VMOT: 1500, M1: 1500 });
  });

  it('a lamp on the way is a load and no supply', () => {
    expect(currents(terminal({ '1': 'IN', '2': 'GND' }), ['fuse', { '1': 'IN', '2': 'VMOT' }], terminal({ '1': 'VMOT', '2': 'GND' }, 500), relay('VMOT', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800)))
      .toEqual({ IN: 1300, VMOT: 1300, OUT: 800 });
  });

  it('a relay with two contacts turns a motor round: each wire is plus once, and the supply carries it once', () => {
    const turn: Placed = ['relay', { COIL1: '5V', COIL2: 'KD', COM1: 'A', COM2: 'B', NC1: 'VMOT', NO1: 'BACK', NC2: 'BACK', NO2: 'VMOT' }, { relayModel: 'finder4052' }];
    expect(currents(battery('VMOT', 'BACK'), turn, terminal({ '1': 'A', '2': 'B' }, 600))).toEqual({ VMOT: 600, BACK: 600, A: 600, B: 600 });
  });

  it('the current of a motor does not run through the relay of another one', () => {
    // The relay brakes its motor: at rest it joins both wires. From plus a way leads through it to minus, but no current takes both contacts
    const braked = (out: string, minus: string, loadMa: number): Placed[] => [relay(out, 'VMOT', minus), terminal({ '1': out, '2': minus }, loadMa)];
    expect(currents(battery('VMOT'), ...braked('OUT', 'GND', 400), ...motor('VMOT', 'M', 1500))).toEqual({ VMOT: 1900, OUT: 400, M: 1500 });
    expect(currents(battery('VMOT', 'BACK'), ...braked('OUT1', 'BACK', 400), ...braked('OUT2', 'BACK', 1500))).toEqual({ VMOT: 1900, OUT1: 400, OUT2: 1500, BACK: 1900 });
  });

  it('the current of a motor does not run through the bridge of another one, which could join plus and GND', () => {
    expect(currents(battery('VMOT'), ...bridge('GND'), ...motor('VMOT', 'M', 1500))).toEqual({ VMOT: 1900, A: 400, M: 1500 });
    // Behind a relay a way leads from the motor back to plus, and with the other wire outside it is the only way to GND
    expect(currents(battery('VMOT'), ...bridge('GND'), relay('VMOT', 'OUT'), ...motor('OUT', 'M', 1500))).toEqual({ VMOT: 1900, A: 400, OUT: 1500, M: 1500 });
    expect(currents(battery('VMOT'), ...bridge('GND'), relay('VMOT', 'OUT'), terminal({ '1': 'OUT', '2': 'X' }, 1500))).toEqual({ VMOT: 1900, A: 400, OUT: 1500 });
    // Over the minus of the battery a way leads to the contact of a relay at rest
    expect(currents(battery('VMOT', 'BACK'), ...bridge('BACK'), relay('OUT', 'VMOT', 'BACK'), terminal({ '1': 'OUT', '2': 'BACK' }, 1500)))
      .toEqual({ VMOT: 1900, A: 400, OUT: 1500, BACK: 1900 });
  });

  it('GND is never the plus of a load, not even when the other contact of a switch shorts the battery', () => {
    const short: Placed[] = [['switch', { '1': 'OUT', '2': 'BAT', '3': 'S' }], ['fuse', { '1': 'S', '2': 'GND' }]];
    expect(currents(battery('BAT'), ...short, terminal({ '1': 'OUT', '2': 'GND' }, 300))).toEqual({ BAT: 300, OUT: 300 });
    // Nor when its other wire leads outside
    expect(currents(battery('VMOT'), ...bridge('GND'), terminal({ '1': 'GND', '2': 'X' }, 900))).toEqual({ VMOT: 400, A: 400 });
  });

  it('a shunt is on the way, the data line of an LED strip is not', () => {
    expect(currents(battery('VMOT'), ...motor('VMOT', 'M', 1500, 'SHUNT'), resistor('SHUNT', 'GND', 1), resistor('SHUNT', 'D6', 1000)))
      .toEqual({ VMOT: 1500, M: 1500, SHUNT: 1500 });
    expect(currents(battery('VLED'), resistor('D6', 'DATA', 330), resistor('DATA', 'GND', 10_000), terminal({ '1': 'VLED', '2': 'DATA', '3': 'GND' }, 2000))).toEqual({ VLED: 2000 });
  });

  it.each([
    ['npn', ['npn', { B: 'D5', C: 'OUT', E: 'GND' }], { '1': 'VMOT', '2': 'OUT' }],
    ['pnp', ['pnp', { B: 'D5', E: 'VMOT', C: 'OUT' }], { '1': 'OUT', '2': 'GND' }],
    ['button', ['button', { '1': 'VMOT', '2': 'OUT' }], { '1': 'OUT', '2': 'GND' }],
    ['inductor', ['inductor', { '1': 'OUT', '2': 'VMOT' }], { '1': 'OUT', '2': 'GND' }],
    ['lm317', ['lm317', { IN: 'VMOT', OUT: 'OUT', ADJ: 'ADJ' }], { '1': 'OUT', '2': 'GND' }],
    ['lm78xx', ['lm78xx', { IN: 'VMOT', OUT: 'OUT', GND: 'GND' }], { '1': 'OUT', '2': 'GND' }]
  ] satisfies ReadonlyArray<[string, Placed, Pins]>)('leads through a part that switches or supplies it: %s', (_, part, pins) => {
    expect(currents(battery('VMOT'), part, terminal(pins, 100))).toEqual({ VMOT: 100, OUT: 100 });
  });

  it('nothing without a value, and nothing for a pole that leads nowhere', () => {
    expect(currents(battery('VMOT'), ...motor('VMOT', 'M', 0))).toEqual({});
    expect(currents(terminal({ '1': 'K1', '2': 'K2' }, 1500))).toEqual({});
  });
});

describe('every position in which the current flows', () => {
  it.each([
    ['two batteries at a slide switch', [battery('A'), battery('B'), slide('A', 'VM', 'B'), ...motor('VM', 'M', 3000)], { A: 3000, B: 3000, VM: 3000, M: 3000 }],
    ['two batteries at a relay', [battery('A'), battery('B'), relay('VM', 'A', 'B'), ...motor('VM', 'M', 3000)], { A: 3000, B: 3000, VM: 3000, M: 3000 }],
    ['two batteries over diodes', [battery('A'), battery('B'), diode('A', 'VM'), diode('B', 'VM'), ...motor('VM', 'M', 3000)], { A: 3000, B: 3000, VM: 3000, M: 3000 }],
    ['a battery and a power supply at a connector', [battery('A'), terminal({ '1': 'IN', '2': 'GND' }), slide('A', 'VM', 'IN'), ...motor('VM', 'M', 3000)], { A: 3000, IN: 3000, VM: 3000, M: 3000 }],
    ['a battery and 5V over diodes', [battery('A'), fuse('5V', 'F'), diode('A', 'VM'), diode('F', 'VM'), ...motor('VM', 'M', 800)], { A: 800, F: 800, VM: 800, M: 800 }],
    ['one battery with two ways', [battery('A'), fuse('A', 'P'), ['lm78xx', { IN: 'A', OUT: 'Q', GND: 'GND' }], slide('P', 'VM', 'Q'), ...motor('VM', 'M', 300)], { A: 300, P: 300, Q: 300, VM: 300, M: 300 }],
    ['two transistors, each with a shunt', [battery('A'), ...motor('A', 'M', 1000, 'S1'), ['nmos', { G: 'D6', D: 'M', S: 'S2' }], resistor('S1', 'GND', 1), resistor('S2', 'GND', 1)], { A: 1000, M: 1000, S1: 1000, S2: 1000 }],
    ['a load with two wires to minus', [battery('A'), terminal({ '1': 'A', '2': 'M', '3': 'GND' }, 700), ['nmos', { G: 'D5', D: 'M', S: 'GND' }]], { A: 700, M: 700 }]
  ] satisfies ReadonlyArray<[string, Placed[], Record<string, number>]>)('%s, in any order of the parts', (_, placed, expected) => {
    expect(currents(...placed)).toEqual(expected);
    expect(currents(...[...placed].reverse())).toEqual(expected);
  });

  it('what lies between GND and the minus of the battery carries the current home', () => {
    expect(currents(battery('A', 'BACK'), fuse('BACK', 'GND'), ...motor('A', 'M', 3000))).toEqual({ A: 3000, M: 3000, BACK: 3000 });
    expect(currents(battery('A', 'BACK'), fuse('BACK', 'N'), slide('N', 'GND', 'X'), ...motor('A', 'M', 3000))).toEqual({ A: 3000, M: 3000, BACK: 3000, N: 3000 });
    // The other battery takes its own way home
    expect(currents(battery('A', 'BACK'), fuse('BACK', 'GND'), battery('B'), ...motor('B', 'M', 3000))).toEqual({ B: 3000, M: 3000 });
  });

  it('a battery that does not feed the load carries nothing home', () => {
    expect(currentsOf(0, [battery('BAT', 'BACK'), fuse('BACK', 'GND')], [servoAt('X', 600)])).toEqual({});
  });

  it('a module that joins two grounds is such a way, too', () => {
    const circuit = circuitOf(battery('A', 'BACK'), ...motor('A', 'M', 3000));
    const driver = { groundNets: ['NET_BACK', 'NET_GND'] } as unknown as SupplyLoad;
    expect([listLoadCurrents(BOARD, circuit, 0).get('NET_BACK'), listLoadCurrents(BOARD, circuit, 0, [driver]).get('NET_BACK')]).toEqual([undefined, 3000]);
  });

  it('what hangs beside the way is no supply', () => {
    // A connector without a value behind a relay of its own
    expect(currents(battery('VMOT'), relay('VMOT', 'X'), terminal({ '1': 'X', '2': 'GND' }), relay('VMOT', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800))).toEqual({ VMOT: 800, OUT: 800 });
    // Another connector behind a fuse, first or last in the list
    const beside = [terminal({ '1': 'IN', '2': 'GND' }), fuse('IN', 'X'), terminal({ '1': 'X', '2': 'GND' }), terminal({ '1': 'IN', '2': 'GND' }, 800)];
    expect([currents(...beside), currents(...[...beside].reverse())]).toEqual([{ IN: 800 }, { IN: 800 }]);
    // VIN gets its voltage from the battery, not the other way round
    expect(currents(battery('BAT'), fuse('BAT', 'F'), slide('F', 'VIN', 'X'), terminal({ '1': 'BAT', '2': 'GND' }, 800))).toEqual({ BAT: 800 });
    expect(currents(battery('BAT'), fuse('BAT', 'F'), slide('F', 'VIN', 'X'), relay('VIN', 'OUT'), terminal({ '1': 'OUT', '2': 'GND' }, 800))).toEqual({ BAT: 800, F: 800, VIN: 800, OUT: 800 });
  });
});

describe('loads that never run at the same time (#262)', () => {
  const lead = [battery('BAT'), fuse('BAT', 'F')];

  it('before a relay with two lamps flows the current of the larger one, behind it that of each', () => {
    expect(currents(...lead, relay('F', 'A', 'B'), terminal({ '1': 'A', '2': 'GND' }, 300), terminal({ '1': 'B', '2': 'GND' }, 200)))
      .toEqual({ BAT: 300, F: 300, A: 300, B: 200 });
  });

  it('what hangs before the relay runs with either of them', () => {
    expect(currents(...lead, relay('F', 'A', 'B'), terminal({ '1': 'A', '2': 'GND' }, 300), terminal({ '1': 'B', '2': 'GND' }, 200), terminal({ '1': 'F', '2': 'GND' }, 50)))
      .toMatchObject({ BAT: 350, F: 350, A: 300, B: 200 });
  });

  it('a net that only one of two ways of a lamp passes gets its current in that position only', () => {
    // The lamp at M runs from A or from B. Beside it, the other lamp needs the switch at A
    const either = [battery('BAT'), slide('A', 'BAT', 'B'), diode('A', 'M'), diode('B', 'M'), terminal({ '1': 'M', '2': 'GND' }, 300), terminal({ '1': 'A', '2': 'GND' }, 200)];
    expect(currents(...either)).toEqual({ BAT: 500, A: 500, B: 300, M: 300 });
  });

  it('two servos at a slide switch take turns, a battery each and the same way home do not', () => {
    const at = (...placed: ReadonlyArray<Placed>): Record<string, number> => currentsOf(0, placed, [servoAt('A', 600), servoAt('B', 700)]);
    expect(at(battery('BAT', 'BACK'), slide('A', 'BAT', 'B'), fuse('BACK', 'GND'))).toEqual({ BAT: 700, A: 600, B: 700, BACK: 700 });
    expect(at(battery('A', 'BACK'), battery('B', 'BACK'), fuse('BACK', 'GND'))).toEqual({ A: 600, B: 700, BACK: 1300 });
  });
});

describe('the board is a load, too (#261)', () => {
  const lamp = (net: string, ma = 2000): Placed => terminal({ '1': net, '2': 'GND' }, ma);

  it.each([
    ['VIN, behind switch and fuse', [battery('BAT'), slide('X', 'BAT', 'S'), fuse('S', 'VIN')], { BAT: 100, S: 100, VIN: 100 }],
    ['VIN, with a lamp there', [battery('BAT'), fuse('BAT', 'VIN'), lamp('VIN')], { BAT: 2100, VIN: 2100 }],
    ['the jack, and a lamp at VIN, which the board feeds from there', [battery('BAT'), fuse('BAT', 'DC_IN'), lamp('VIN')], { BAT: 2100, DC_IN: 2100, VIN: 2000 }],
    ['5V over a diode', [battery('BAT'), diode('BAT', '5V')], { BAT: 100 }],
    ['VIN, with a fuse in the minus wire', [battery('BAT', 'BACK'), fuse('BAT', 'VIN'), fuse('BACK', 'GND')], { BAT: 100, VIN: 100, BACK: 100 }],
    ['VIN over a regulator', [battery('BAT'), ['lm78xx', { IN: 'BAT', OUT: 'REG', GND: 'GND' }], fuse('REG', 'VIN')], { BAT: 100, REG: 100, VIN: 100 }]
  ] satisfies ReadonlyArray<[string, Placed[], Record<string, number>]>)('a battery at %s', (_, placed, expected) => {
    expect(currentsOf(100, placed)).toEqual(expected);
    expect(currentsOf(100, [...placed].reverse())).toEqual(expected);
  });

  it('a lamp at 5V counts once: its current is part of what the board draws', () => {
    const at5V = [battery('BAT', 'BACK'), fuse('BAT', '5V'), fuse('BACK', 'GND')];
    expect(currentsOf(2100, [...at5V, lamp('5V')])).toEqual({ BAT: 2100, BACK: 2100 });
    expect(currentsOf(2100, [...at5V, relay('5V', 'OUT'), lamp('OUT')])).toEqual({ BAT: 2100, BACK: 2100, OUT: 2000 });
    // The battery itself at 5 V
    expect(currentsOf(2100, [battery('5V', 'BACK'), fuse('BACK', 'GND'), relay('5V', 'OUT'), lamp('OUT')])).toEqual({ BACK: 2100, OUT: 2000 });
    // Before 5V it hangs on the battery and is no part of the board
    expect(currentsOf(100, [...at5V, lamp('BAT')])).toEqual({ BAT: 2100, BACK: 2100 });
  });

  it('a servo behind a fuse at 5V has a supply of its own, so it counts beside the board', () => {
    expect(currentsOf(100, [battery('BAT'), diode('BAT', '5V'), fuse('5V', 'K')], [servoAt('K', 600)])).toEqual({ BAT: 700, K: 600 });
  });

  it('at a slide switch the battery feeds the board or the lamp, and two batteries take turns', () => {
    expect(currentsOf(500, [battery('BAT'), slide('VIN', 'BAT', 'OUT'), lamp('OUT', 300)])).toEqual({ BAT: 500, VIN: 500, OUT: 300 });
    expect(currentsOf(500, [battery('A'), battery('B'), slide('A', 'M', 'B'), fuse('M', 'VIN')])).toEqual({ A: 500, B: 500, M: 500, VIN: 500 });
  });

  it('a battery at the jack feeds what hangs at VIN, also when one wire of the lamp is not drawn yet, and 5V behind VIN is no second supply', () => {
    const atJack = [battery('BAT'), fuse('BAT', 'DC_IN')];
    expect(currentsOf(100, [...atJack, terminal({ '1': 'VIN', '2': 'M' }, 300)])).toEqual({ BAT: 400, DC_IN: 400, VIN: 300 });
    expect(currentsOf(100, [...atJack, lamp('VIN', 300), fuse('VIN', 'F'), fuse('F', '5V')])).toEqual({ BAT: 400, DC_IN: 400, VIN: 300 });
  });

  it.each([
    ['not when a fuse leads to VIN as well', fuse('BAT', 'VIN'), 100],
    ['but when that way has a relay, which can be open', relay('BAT', 'VIN'), 400],
    ['and when that way has an LM317, which makes another voltage', ['lm317', { IN: 'BAT', OUT: 'VIN', ADJ: 'ADJ' }], 400]
  ] satisfies ReadonlyArray<[string, Placed, number]>)('the jack carries the current of a lamp at VIN, %s', (_, second, jackMa) => {
    const placed = [battery('BAT'), fuse('BAT', 'DC_IN'), second, lamp('VIN', 300)];
    expect(currentsOf(100, placed).DC_IN).toBe(jackMa);
    expect(currentsOf(100, [...placed].reverse()).DC_IN).toBe(jackMa);
  });

  it('of two inputs the source reaches one after the other, the first one carries what hangs at 5V', () => {
    expect(currentsOf(0, [battery('BAT'), resistor('BAT', 'VIN', 1), resistor('VIN', 'DC_IN', 1), terminal({ '1': '5V', '2': 'M' }, 300)])).toEqual({ BAT: 300, VIN: 300 });
  });

  it('nothing without a way from a source to the board: then it runs on USB', () => {
    expect(currentsOf(500, [battery('BAT'), ...motor('BAT', 'M', 300)])).toEqual({ BAT: 300, M: 300 });
    // The plug at VIN can be a way in or a way out
    expect(currentsOf(500, [terminal({ '1': 'IN', '2': 'GND' }), fuse('IN', 'VIN')])).toEqual({});
    expect(currentsOf(500, [battery('BAT'), diode('VIN', 'BAT')])).toEqual({});
    expect(currentsOf(500, [battery('BAT'), fuse('BAT', 'VIN'), fuse('BAT', 'GND')])).toEqual({});
  });

  it('a lamp at VIN needs its wide trace there also when nobody drew what feeds VIN', () => {
    expect(currentsOf(500, [lamp('VIN')])).toEqual({ VIN: 2000 });
  });

  it.each(listBoards().flatMap((board) => (board.powerInputs ?? []).map((input) => [board, input] as const)))('$0.id: a battery at $1.id', (board, { plusPin }) => {
    const input = resolveBoardNet(board, plusPin).id.slice(4);
    expect(currentsOf(80, [battery('BAT', 'BACK'), fuse('BAT', 'F'), diode('F', input), fuse('BACK', 'GND')], [], board)).toMatchObject({ BAT: 80, F: 80, BACK: 80 });
  });
});

describe('the value at the connector', () => {
  const paramsWith = (loadMa: number | string): CircuitPartInstance['params'] => addDiscretePart(createEmptyCircuit(BOARD.id), 'terminal', { params: { loadMa } }).part.params;

  it('is a whole number of mA within the limits, and stored only when there is a load', () => {
    expect([1500.4, 99_999].map((ma) => paramsWith(ma).loadMa)).toEqual([1500, 10_000]);
    for (const none of [0, -5, '', 'x']) expect(paramsWith(none)).toEqual({ pinCount: 2 });
  });

  describe('the field', () => {
    beforeEach(() => { useBoard(BOARD.id); setLocale('en'); });

    const hasField = (circuit: CircuitDocument, refDes: string): boolean => {
      state.circuit = circuit;
      return String(renderCircuitInspectorHtml(state, derive().supplies, circuit.parts.find((p) => p.refDes === refDes)!.id, null)).includes('data-param-key="loadMa"');
    };

    it('is offered at every connector for a load, but not where the battery plugs in', () => {
      settingsStore.applyPreset('professional', false);
      const pins = { '1': 'VMOT', '2': 'M' };
      const circuit = circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' }), terminal(pins), ['jst-xh', pins], ['pin-header', pins], ['nmos', { D: 'M' }]);
      expect(['J1', 'J2', 'J3', 'J4', 'Q1'].map((ref) => hasField(circuit, ref))).toEqual([false, true, true, true, false]);
    });

    it('is shown wherever it has a value, so nobody searches for a current that is counted', () => {
      settingsStore.applyPreset('intermediate', false);
      expect(hasField(circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' })), 'J1')).toBe(false);
      expect(hasField(circuitOf(battery('VMOT'), terminal({ '1': 'VMOT', '2': 'GND' }, 500)), 'J1')).toBe(true);
    });
  });
});

describe('the Shield with a load', () => {
  const shieldOf = (circuit: CircuitDocument, existingShield: ShieldDocument | null = null, activeModules: ActiveComponentInstance[] = []): ShieldDocument =>
    syncHardwareAndCircuitToShield({ board: BOARD, catalog: CATALOG, activeModules, circuit, existingShield }).doc;
  const netOf = (doc: ShieldDocument, name: string): ShieldNetDef => doc.nets.find((n) => n.id === `NET_${name}`)!;
  const circuit = circuitOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), ['switch', { '1': 'BAT', '2': 'VMOT' }], ...motor('VMOT', 'M', 3000));
  const load = circuit.parts.find((p) => p.params.loadMa)!;

  it('the coach names a trace that is too narrow for the motor, and a new trace has the right width', () => {
    const doc = shieldOf(circuit);
    const trace = { id: 't', netId: 'NET_M', layer: 'F.Cu', x1Um: 0, y1Um: 0, x2Um: 10_000, y2Um: 0 } as const;
    const issuesAt = (widthUm: number): string[] => analyzeIpc2221Traces({ ...doc, traces: [{ ...trace, widthUm }] }).issues.map((i) => i.title);
    expect(issuesAt(406)).toEqual(['M: 0.41 mm trace too narrow for 3.00 A']);
    const width = getDefaultTraceWidthForNet(doc, 'NET_M');
    expect(width).toBeGreaterThan(1300);
    expect(issuesAt(width)).toEqual([]);
    expect(getDefaultTraceWidthForNet(doc, 'NET_BAT')).toBe(width);
    expect(getDefaultTraceWidthForNet(doc, 'NET_D5')).toBe(doc.rules.defaultTraceWidthUm);
  });

  it('behind a change-over switch the trace of the second battery is as wide as that of the first (#258)', () => {
    const doc = shieldOf(circuitOf(battery('A'), terminal({ '1': 'A', '2': 'GND' }), battery('B'), terminal({ '1': 'B', '2': 'GND' }), slide('A', 'VM', 'B'), ...motor('VM', 'M', 3000)));
    expect(['A', 'B', 'VM', 'M'].map((net) => netOf(doc, net).maxCurrentMa)).toEqual([3000, 3000, 3000, 3000]);
    expect(getDefaultTraceWidthForNet(doc, 'NET_B')).toBe(getDefaultTraceWidthForNet(doc, 'NET_A'));
    const trace = { id: 't', netId: 'NET_B', layer: 'F.Cu', x1Um: 0, y1Um: 0, x2Um: 10_000, y2Um: 0, widthUm: 406 } as const;
    expect(analyzeIpc2221Traces({ ...doc, traces: [trace] }).issues.map((i) => i.title)).toEqual(['B: 0.41 mm trace too narrow for 3.00 A']);
  });

  it('a motor driver that joins the minus of the battery with GND is on the way home', () => {
    const own = circuitOf(battery('A', 'BACK'), terminal({ '1': 'A', '2': 'BACK' }), ...motor('A', 'M', 3000));
    const driver = { instanceId: 'drv', compId: 'tb6612fng', pinMap: { GND: 'I2C1_GND' }, supplyNets: { M_VM: 'NET_A', M_GND: 'NET_BACK' } } as unknown as ActiveComponentInstance;
    expect([shieldOf(own), shieldOf(own, null, [driver])].map((doc) => netOf(doc, 'BACK').maxCurrentMa)).toEqual([undefined, 3000]);
  });

  it('the coach names the trace of the battery and of VIN that is too narrow for the board and its lamp, but none at 5V (#261)', () => {
    const own = circuitOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), slide('X', 'BAT', 'S'), fuse('S', 'VIN'), terminal({ '1': 'VIN', '2': 'GND' }, 1500), terminal({ '1': '5V', '2': 'GND' }, 1500));
    const { doc } = syncHardwareAndCircuitToShield({ board: BOARD, catalog: CATALOG, activeModules: [], circuit: own, boardMa: 1600 });
    const traces = ['BAT', 'S', 'VIN', '5V', 'GND'].map((net, i) =>
      ({ id: net, netId: `NET_${net}`, layer: 'F.Cu', x1Um: 0, y1Um: i * 5_000, x2Um: 10_000, y2Um: i * 5_000, widthUm: 406 }) as const);
    expect(analyzeIpc2221Traces({ ...doc, traces }).issues.map((i) => i.title))
      .toEqual(['VIN', 'BAT', 'S'].map((net) => `${netOf(doc, net).label}: 0.41 mm trace too narrow for 3.10 A`));
    expect(getDefaultTraceWidthForNet(doc, 'NET_VIN')).toBe(getDefaultTraceWidthForNet(doc, 'NET_BAT'));
  });

  it('the view hands over what the board draws today, when it opens and when a module changes its place (#261)', () => {
    const board = useBoard(BOARD.id);
    state.active = [{ instanceId: 'm0', compId: 'bmp280', i2cHeader: null, pinMap: { VCC: 'PWR_5V', GND: 'PWR_GND1', SCL: 'TOP_SCL', SDA: 'TOP_SDA' }, customPos: null, rotation: 0 }];
    state.circuit = circuitOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), slide('X', 'BAT', 'VIN'));
    state.shield = null;
    dropDerived();
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    const alone = derive().usbCurrent.total;
    expect(alone).toBeGreaterThan(20);
    expect([netOf(store.doc!, 'BAT'), netOf(store.doc!, 'VIN')].map((net) => net.maxCurrentMa)).toEqual([alone, alone]);

    state.circuit = circuitOf(battery('BAT'), terminal({ '1': 'BAT', '2': 'GND' }), slide('X', 'BAT', 'VIN'), terminal({ '1': '5V', '2': 'GND' }, 700));
    dropDerived();
    const module = store.doc!.parts.find((part) => part.role === 'module-bridge')!;
    store.changeModuleBridgeMode(module.id, module.moduleBridgeMode === 'cable-breakout' ? 'socket-on-shield' : 'cable-breakout');
    expect(netOf(store.doc!, 'BAT').maxCurrentMa).toBe(alone + 700);
  });

  it('the current goes when the value is emptied', () => {
    const before = shieldOf(circuit);
    expect(netOf(before, 'M').maxCurrentMa).toBe(3000);
    const after = shieldOf(updateDiscretePartParams(circuit, load.id, { loadMa: 0 }), before);
    expect(after.nets.filter((n) => n.maxCurrentMa !== undefined)).toEqual([]);
  });
});
