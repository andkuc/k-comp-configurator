// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #251 A slide switch or a relay between two sources: each source counts only what it can feed in one of the positions
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, pickOwnSupply } from '../core/power';
import { addComponent } from '../store/project';
import type { SupplyLoad, SupplyStatus } from '../types';
import { battery, circuitOf, relay, terminal, type Pins, type Placed } from './helpers/load-circuits';
import { state } from './helpers/project-state';
import { makeRandom } from './helpers/section-oracle';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];

const slide = (first: string, middle: string, second: string): Placed => ['switch', { '1': first, '2': middle, '3': second }];
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const lamp = (plus: string, loadMa: number, minus = 'GND'): Placed => terminal({ '1': plus, '2': minus }, loadMa);
const bigRelay = (pins: Pins): Placed => ['relay', pins, { relayModel: 'finder4052' }];

const statusesOf = (placed: ReadonlyArray<Placed>, loads: ReadonlyArray<SupplyLoad> = []): SupplyStatus[] =>
  computeSupplyStatuses(BOARD, circuitOf(...placed), BOARD.electrical.baseCurrentMa, [], loads);
/** `BT1 connected 300+100`: a source, its state and the currents of the loads it feeds. */
const fedBy = (...placed: ReadonlyArray<Placed>): string[] =>
  statusesOf(placed).map((s) => `${s.refDes} ${s.state} ${s.report?.connectorLoads.map((l) => l.currentMa).join('+') ?? ''}`.trim());

describe('two batteries at a change-over switch', () => {
  const two = [battery('A'), battery('B')];

  it.each([
    ['a slide switch', slide('A', 'COM', 'B')],
    ['a slide switch the other way round', slide('B', 'COM', 'A')],
    ['a relay', relay('COM', 'A', 'B')],
    ['a relay the other way round', relay('COM', 'B', 'A')]
  ] satisfies ReadonlyArray<[string, Placed]>)('%s: both feed what hangs in the middle, and each what hangs straight at it', (_, contact) => {
    const lamps = [lamp('COM', 300), lamp('A', 20), lamp('B', 10)];
    expect(fedBy(...two, contact, ...lamps)).toEqual(['BT1 connected 300+20', 'BT2 connected 300+10']);
    expect(fedBy(...two, ...[...lamps].reverse(), contact)).toEqual(['BT1 connected 20+300', 'BT2 connected 10+300']);
  });

  it('a relay that changes both wires, with one battery at GND: the other one needs no common ground', () => {
    const both = bigRelay({ COM1: 'P', NC1: 'A', NO1: 'B', COM2: 'M', NC2: 'BACK', NO2: 'GND' });
    expect(fedBy(battery('A', 'BACK'), battery('B'), both, lamp('P', 300, 'M'))).toEqual(['BT1 connected 300', 'BT2 connected 300']);
  });

  it('the switch in the minus wires: neither counts the lamp straight at the minus of the other', () => {
    const minus = [battery('A', 'M1'), battery('A', 'M2'), slide('M1', 'GND', 'M2')];
    expect(fedBy(...minus, lamp('A', 300), lamp('A', 10, 'M1'), lamp('A', 20, 'M2'))).toEqual(['BT1 connected 300+10', 'BT2 connected 300+20']);
  });

  it('a minus wire that leads to GND only from one contact to the other does not get there', () => {
    expect(fedBy(battery('A', 'M1'), slide('M1', 'X', 'GND'), lamp('A', 300))).toEqual(['BT1 no-gnd 300']);
    expect(fedBy(battery('A', 'M1'), slide('X', 'M1', 'GND'), lamp('A', 300))).toEqual(['BT1 connected 300']);
  });

  it('a switch with GND at its other contact is never plus and GND at once', () => {
    // Behind the jack the board passes the current on to VIN
    const atJack = [battery('A'), slide('A', 'DC_IN', 'GND')];
    expect(fedBy(...atJack, lamp('VIN', 300))).toEqual(['BT1 connected 300']);
    expect(fedBy(...atJack, lamp('VIN', 300, 'DC_IN'))).toEqual(['BT1 connected']);
    // Both ends of the lamp are joined, so nothing flows through it
    expect(fedBy(battery('A'), slide('A', 'X', 'GND'), fuse('X', 'Y'), lamp('X', 300, 'Y'))).toEqual(['BT1 open']);
    expect(fedBy(battery('A'), slide('A', 'X', 'GND'), fuse('GND', 'Y'), lamp('GND', 300, 'Y'))).toEqual(['BT1 open']);
  });
});

describe('a servo at a change-over switch', () => {
  let servo: SupplyLoad;
  beforeEach(async () => {
    resetArchEnv('kcomp-v2');
    await addComponent('sg90-180');
    servo = getWouldBeLoad(state.active, state.active[0])!;
  });

  it('stands in the card of the battery it hangs at, and in both when it hangs in the middle', () => {
    const at = (net: string): number[] =>
      statusesOf([battery('A'), battery('B'), slide('A', 'COM', 'B')], [{ ...servo, netId: `NET_${net}` }]).map((s) => s.report?.consumers.length ?? 0);
    expect([at('A'), at('COM'), at('B')]).toEqual([[1, 0], [1, 1], [0, 1]]);
  });

  it('gets its place in the middle, never at the other battery', () => {
    const circuit = circuitOf(battery('A'), slide('A', 'COM', 'B'), battery('B', 'BACK'));
    const choice = pickOwnSupply(circuit, computeSupplyStatuses(BOARD, circuit, BOARD.electrical.baseCurrentMa, [], []), servo);
    expect([choice?.supply.refDes, choice?.plusNet]).toEqual(['BT1', 'NET_COM']);
  });
});

describe('the way through more than one contact', () => {
  it('relay contacts in a row are a way when they close together', () => {
    const inRow = (end: string): Placed[] => [battery('A'), bigRelay({ COM1: 'A', NO1: 'M', COM2: 'M', [end]: 'OUT' }), lamp('OUT', 300)];
    expect(fedBy(...inRow('NO2'))).toEqual(['BT1 connected 300']);
    expect(fedBy(...inRow('NC2'))).toEqual(['BT1 open']);
  });

  it('two slide switches turn a motor round, and one alone switches a lamp that hangs at plus', () => {
    expect(fedBy(battery('A'), slide('A', 'M1', 'GND'), slide('A', 'M2', 'GND'), lamp('M1', 300, 'M2'))).toEqual(['BT1 connected 300']);
    expect(fedBy(battery('A'), slide('A', 'M1', 'GND'), lamp('A', 300, 'M1'))).toEqual(['BT1 connected 300']);
    expect(fedBy(battery('A'), slide('A', 'M1', 'X'), lamp('A', 300, 'M1'))).toEqual(['BT1 open']);
  });

  it('a slide switch at plus or, over a relay, at GND: the lamp there runs from either end', () => {
    const either = [battery('A'), slide('A', 'COM', 'R'), relay('R', 'GND')];
    expect(fedBy(...either, lamp('COM', 300))).toEqual(['BT1 connected 300']);
    expect(fedBy(...either, lamp('A', 300, 'COM'))).toEqual(['BT1 connected 300']);
  });

  it('no load is fed over two transistors that short the battery', () => {
    // A bridge at the first battery. The lamp behind the relay belongs to the second one, and both have the same minus
    const bridge: Placed[] = [['pnp', { B: 'D5', E: 'A', C: 'H' }], ['npn', { B: 'D6', C: 'H', E: 'BACK' }], lamp('H', 400, 'BACK')];
    expect(fedBy(battery('A', 'BACK'), battery('B', 'BACK'), ...bridge, relay('OUT', 'B', 'BACK'), lamp('OUT', 300, 'BACK'))).toEqual(['BT1 connected 400', 'BT2 connected 300']);
  });

  it('a longer way counts when the shortest one needs the switch in the wrong position', () => {
    const detour = [slide('A', 'M', 'OUT'), fuse('A', 'F'), fuse('F', 'M')];
    expect(fedBy(battery('A'), ...detour, lamp('OUT', 300))).toEqual(['BT1 connected 300']);
    expect(fedBy(battery('A'), ...[...detour].reverse(), lamp('OUT', 300))).toEqual(['BT1 connected 300']);
    expect(fedBy(battery('A'), detour[0], lamp('OUT', 300))).toEqual(['BT1 open']);
  });

  it('forty times two switches side by side are no riddle', () => {
    const row = Array.from({ length: 40 }, (_, i): Placed[] => [slide(`N${i}`, `N${i + 1}`, 'X'), slide(`N${i}`, `N${i + 1}`, 'Y')]).flat();
    expect(fedBy(battery('N0'), ...row, lamp('N40', 300))).toEqual(['BT1 connected 300']);
  });

  it('is what comes out when every position is looked at on its own, in random circuits', () => {
    const CONTACTS: Readonly<Record<string, ReadonlyArray<readonly [string, string, number]>>> = {
      switch: [['2', '1', 0], ['2', '3', 1]],
      relay: [['COM', 'NC', 0], ['COM', 'NO', 1], ['COM1', 'NC1', 0], ['COM1', 'NO1', 1], ['COM2', 'NC2', 0], ['COM2', 'NO2', 1]]
    };
    // What is closed in one position: a slide switch is a piece of the lead there like a fuse, and a relay switches like a button
    const inPosition = ([id, pins]: Placed, at: number): Placed[] =>
      CONTACTS[id].filter(([a, b, when]) => when === at && pins[a] && pins[a] !== pins[b]).map(([a, b]) => [id === 'switch' ? 'fuse' : 'button', { '1': pins[a], '2': pins[b] }]);
    const joins = (wires: ReadonlyArray<Placed>, from: string): Set<string> => {
      const nets = new Set([from]);
      for (const net of nets) for (const [id, pins] of wires) if (id !== 'battery' && id !== 'terminal' && Object.values(pins).includes(net)) Object.values(pins).forEach((n) => nets.add(n));
      return nets;
    };
    const feeds = (placed: ReadonlyArray<Placed>): string[] => statusesOf(placed).flatMap((s) => (s.report?.connectorLoads ?? []).map((l) => `${s.refDes} ${l.ref}`));

    const rnd = makeRandom(251);
    const pick = <T,>(list: ReadonlyArray<T>): T => list[Math.floor(rnd() * list.length)];
    const pins = (...names: string[]): Pins => Object.fromEntries(names.map((name) => [name, pick(['A', 'B', 'BACK', 'GND', 'X', 'Y', 'Z', 'W'])]));
    const PARTS: ReadonlyArray<() => Placed> = [
      () => ['switch', pins('1', '2', '3')], () => ['switch', pins('1', '2', '3')], () => ['relay', pins('COM', 'NO', 'NC')], () => ['fuse', pins('1', '2')],
      () => bigRelay(pins('COM1', 'NO1', 'NC1', 'COM2', 'NO2', 'NC2')), ...Array.from({ length: 3 }, () => () => terminal(pins('1', '2'), 100))
    ];
    let [compared, withLoads] = [0, 0];
    for (let i = 0; i < 1500; i++) {
      const placed = [battery('A', pick(['GND', 'BACK'])), battery('B'), ...Array.from({ length: 3 + Math.floor(rnd() * 5) }, () => pick(PARTS)())];
      const switches = placed.filter(([id]) => id in CONTACTS);
      const positions = Array.from({ length: 2 ** switches.length }, (_, choice) => placed.flatMap((p) => (p[0] in CONTACTS ? inPosition(p, (choice >> switches.indexOf(p)) & 1) : [p])));
      const isShort = (wires: ReadonlyArray<Placed>): boolean =>
        ['B', 'GND', placed[0][1]['-']].some((net) => joins(wires, 'A').has(net)) || ['GND', placed[0][1]['-']].some((net) => joins(wires, 'B').has(net));
      if (positions.some(isShort)) continue;
      const expected = [...new Set(positions.flatMap(feeds))].sort();
      expect(feeds(placed).sort(), JSON.stringify(placed)).toEqual(expected);
      compared++;
      if (expected.length > 0) withLoads++;
    }
    expect([compared > 300, withLoads > 100]).toEqual([true, true]);
  });
});
