// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #258 Random circuits: the nets that carry the current of a lamp or a servo, against a calculation of every position of the switches on its own
import { expect, it } from 'vitest';
import { listLoadCurrents } from '../core/circuit';
import { currentMaInto, solveNetwork, type CurrentPath } from '../core/power/network';
import type { SupplyLoad } from '../types';
import { createDice } from './design-record/dice';
import { battery, circuitOf, terminal, type Pins, type Placed } from './helpers/load-circuits';

/** What is joined at rest, what in the other position, and what always. A transistor and a diode let the current pass one way only. */
const CONTACTS: Readonly<Record<string, { readonly rest?: string[]; readonly on?: string[]; readonly always?: string[]; readonly oneWay?: true }>> = {
  fuse: { always: ['1 2'] },
  diode: { always: ['A K'], oneWay: true },
  switch: { rest: ['2 1'], on: ['2 3'] },
  relay: { rest: ['COM NC', 'COM1 NC1', 'COM2 NC2'], on: ['COM NO', 'COM1 NO1', 'COM2 NO2'] },
  button: { on: ['1 2'] },
  nmos: { on: ['D S'], oneWay: true },
  npn: { on: ['C E'], oneWay: true },
  pnp: { on: ['E C'], oneWay: true }
};
const LOAD_OHM = 1000;

/** The nets that carry current in any position, and those that carry all of it in one. Each battery feeds the load alone. */
function calculate(placed: ReadonlyArray<Placed>, load: CurrentPath): { some: Set<string>; all: Set<string> } {
  const out = { some: new Set<string>(), all: new Set<string>() };
  const moving = placed.filter(([id]) => CONTACTS[id]?.on);
  // On its way from one contact to the other a switch joins nothing, so it has three positions
  const positions = moving.reduce<ReadonlyArray<ReadonlyArray<'rest' | 'on' | 'between'>>>(
    (all, [id]) => all.flatMap((before) => [[...before, 'rest'], [...before, 'on'], ...(CONTACTS[id].rest ? [[...before, 'between'] as const] : [])]), [[]]);
  for (const [, source] of placed.filter(([id]) => id === 'battery')) {
    for (const position of positions) {
      const paths: CurrentPath[] = placed.flatMap(([id, pins], i) => {
        const { always = [], oneWay, ...contacts } = CONTACTS[id] ?? {};
        const at = position[moving.indexOf(placed[i])];
        return [...always, ...(at === 'rest' || at === 'on' ? contacts[at] ?? [] : [])]
          .map((contact) => contact.split(' ').map((pin) => pins[pin]))
          .filter(([from, to]) => from && to && from !== to)
          .map(([from, to]) => ({ from, to, ohm: 0.1, dropV: 0, ...(oneWay ? { oneWay } : {}) }));
      });
      const supply: CurrentPath = { from: source['-'], to: source['+'], ohm: 0.1, dropV: -9 };
      const wires = [...paths, supply, load];
      const solved = solveNetwork(wires, new Map([[source['-'], 0]]));
      if ('undecided' in solved) throw new Error('No transistor here has a gate');
      const into = (net: string, path: CurrentPath): number => (path.from === net || path.to === net ? currentMaInto(net, path, solved) : 0);
      const loadMa = Math.abs(into(load.to, load));
      const isShorted = into(supply.to, supply) > 3 * loadMa;
      if (loadMa < 0.5 * (9000 / LOAD_OHM) || isShorted) continue;
      for (const net of new Set(wires.flatMap(({ from, to }) => [from, to]))) {
        const through = wires.reduce((sum, path) => sum + Math.max(0, into(net, path)), 0);
        if (through > 0.01 * loadMa) out.some.add(net);
        if (through > 0.97 * loadMa) out.all.add(net);
      }
    }
  }
  return out;
}

it('a net counts when the whole current can lead through it, and none counts that never carries any', () => {
  const dice = createDice(258);
  const NETS = ['A', 'B', 'GND', 'X', 'Y', 'Z', 'W'];
  const pins = (...names: string[]): Pins => Object.fromEntries(names.map((name) => [name, dice.pick(NETS)!]));
  const PARTS: ReadonlyArray<() => Placed[]> = [
    () => [['switch', pins('1', '2', '3')]],
    () => [['relay', pins('COM', 'NO', 'NC')]],
    () => [['relay', pins('COM1', 'NO1', 'NC1', 'COM2', 'NO2', 'NC2'), { relayModel: 'finder4052' }]],
    () => [['fuse', pins('1', '2')]],
    () => [['diode', pins('A', 'K')]],
    () => [['button', pins('1', '2')]],
    () => [['nmos', pins('D', 'S')]],
    // A bridge can short the battery
    () => [['pnp', { E: dice.pick(['A', 'B', 'X'])!, C: 'H' }], ['npn', { C: 'H', E: dice.pick(['GND', 'BACK'])! }]]
  ];
  let withCurrent = 0;
  for (let i = 0; i < 1500; i++) {
    const back: Placed[] = [battery('B', 'BACK'), ['fuse', { '1': 'BACK', '2': 'GND' }]];
    const parts = Array.from({ length: 2 + dice.below(3) }, () => dice.pick(PARTS)!()).flat();
    // A lamp at a connector works both ways round. A servo has a plus wire, and that never hangs on GND
    const isServo = dice.onceIn(3);
    const [from, to] = [dice.pick(isServo ? NETS.filter((net) => net !== 'GND') : [...NETS, 'BACK'])!, dice.pick(NETS)!];
    const placed: Placed[] = [battery('A'), ...back, ...parts, ...(isServo ? [] : [terminal({ '1': from, '2': to }, 100)])];
    const servos = isServo ? [{ netId: `NET_${from}`, groundNets: [`NET_${to}`], currentMa: 10, stallMa: 100 } as unknown as SupplyLoad] : [];
    const { some, all } = calculate(placed, { from, to, ohm: LOAD_OHM, dropV: 0, ...(isServo ? { oneWay: true } : {}) });
    // The circuit is not closed in any position. Then only the part of the way that is here counts, see load-currents.test.ts
    if (some.size === 0) continue;
    withCurrent++;
    const counted = [...listLoadCurrents(circuitOf(...placed), servos).keys()].map((id) => id.slice(4));
    expect(counted.filter((net) => !some.has(net)), `too many from ${from} to ${to} in ${JSON.stringify(placed)}`).toEqual([]);
    expect([...all].filter((net) => net !== 'GND' && !counted.includes(net)), `missing from ${from} to ${to} in ${JSON.stringify(placed)}`).toEqual([]);
  }
  expect(withCurrent).toBeGreaterThan(250);
});
