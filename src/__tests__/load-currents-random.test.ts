// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #258 #261 #262 Random circuits: the nets that carry the current of the board, of lamps and servos, and how much of it, against a calculation of every position of the switches on its own
import { expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { listLoadCurrents } from '../core/circuit';
import { resolveBoardNet } from '../core/board-nets';
import { computeSupplyStatuses, listBoardLoads, listLoadCircuits, loadAtConnector, loadMaOf } from '../core/power';
import { currentMaInto, solveNetwork, type CurrentPath } from '../core/power/network';
import type { CircuitPartInstance, SupplyLoad } from '../types';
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
/** The load alone draws 9 mA. */
const SHORT_MA = 1000;

interface Carrying {
  readonly some: Set<string>;
  readonly all: Set<string>;
}

/** For every position the nets that carry current of the load, and those that carry all of it. Each battery feeds the load alone. */
function calculate(placed: ReadonlyArray<Placed>, load: CurrentPath): { inPosition: Carrying[]; canShort: boolean } {
  const moving = placed.filter(([id]) => CONTACTS[id]?.on);
  // On its way from one contact to the other a switch joins nothing, so it has three positions
  const positions = moving.reduce<ReadonlyArray<ReadonlyArray<'rest' | 'on' | 'between'>>>(
    (all, [id]) => all.flatMap((before) => [[...before, 'rest'], [...before, 'on'], ...(CONTACTS[id].rest ? [[...before, 'between'] as const] : [])]), [[]]);
  let canShort = false;
  const inPosition = positions.map((position): Carrying => {
    const out = { some: new Set<string>(), all: new Set<string>() };
    for (const [, source] of placed.filter(([id]) => id === 'battery')) {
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
      const supplyMa = into(supply.to, supply);
      if (supplyMa > SHORT_MA) canShort = true;
      if (loadMa < 0.5 * (9000 / LOAD_OHM) || supplyMa > 3 * loadMa) continue;
      for (const net of new Set(wires.flatMap(({ from, to }) => [from, to]))) {
        const through = wires.reduce((sum, path) => sum + Math.max(0, into(net, path)), 0);
        if (through > 0.01 * loadMa) out.some.add(net);
        if (through > 0.97 * loadMa) out.all.add(net);
      }
    }
    return out;
  });
  return { inPosition, canShort };
}

const NETS = ['A', 'B', 'GND', 'X', 'Y', 'Z', 'W'];
const BACK: ReadonlyArray<Placed> = [battery('B', 'BACK'), ['fuse', { '1': 'BACK', '2': 'GND' }]];
type Dice = ReturnType<typeof createDice>;

/** Two to four switches, fuses and transistors between any of the nets. */
function rollParts(dice: Dice, nets: ReadonlyArray<string> = NETS): Placed[] {
  const pins = (...names: string[]): Pins => Object.fromEntries(names.map((name) => [name, dice.pick(nets)!]));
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
  return Array.from({ length: 2 + dice.below(3) }, () => dice.pick(PARTS)!()).flat();
}

interface Rolled {
  readonly lamps: ReadonlyArray<Placed>;
  readonly servos: ReadonlyArray<SupplyLoad>;
  readonly path: CurrentPath;
  readonly ma: number;
}

/** A lamp at a connector works both ways round. A servo has a plus wire, and that never hangs on GND. */
function rollLoad(dice: Dice, ma: number): Rolled {
  const isServo = dice.onceIn(3);
  const [from, to] = [dice.pick(isServo ? NETS.filter((net) => net !== 'GND') : [...NETS, 'BACK'])!, dice.pick(NETS)!];
  return {
    lamps: isServo ? [] : [terminal({ '1': from, '2': to }, ma)],
    servos: isServo ? [{ netId: `NET_${from}`, groundNets: [`NET_${to}`], currentMa: 10, stallMa: ma } as unknown as SupplyLoad] : [],
    path: { from, to, ohm: LOAD_OHM, dropV: 0, ...(isServo ? { oneWay: true } : {}) },
    ma
  };
}

const union = (sets: ReadonlyArray<Set<string>>): Set<string> => new Set(sets.flatMap((set) => [...set]));

it('a net counts when the whole current can lead through it, and none counts that never carries any', () => {
  const dice = createDice(258);
  let withCurrent = 0;
  for (let i = 0; i < 1500; i++) {
    const parts = rollParts(dice);
    const { lamps, servos, path } = rollLoad(dice, 100);
    const { from, to } = path;
    const placed: Placed[] = [battery('A'), ...BACK, ...parts, ...lamps];
    const { inPosition } = calculate(placed, path);
    const [some, all] = [union(inPosition.map((at) => at.some)), union(inPosition.map((at) => at.all))];
    // The circuit is not closed in any position. Then only the part of the way that is here counts, see load-currents.test.ts
    if (some.size === 0) continue;
    withCurrent++;
    const counted = [...listLoadCurrents(BOARDS['kcomp-v2'], circuitOf(...placed), 0, servos).keys()].map((id) => id.slice(4));
    expect(counted.filter((net) => !some.has(net)), `too many from ${from} to ${to} in ${JSON.stringify(placed)}`).toEqual([]);
    expect([...all].filter((net) => net !== 'GND' && !counted.includes(net)), `missing from ${from} to ${to} in ${JSON.stringify(placed)}`).toEqual([]);
  }
  expect(withCurrent).toBeGreaterThan(250);
});

it('the board at VIN: each net on its way carries its current, and no other one', () => {
  const dice = createDice(261);
  let withCurrent = 0;
  for (let i = 0; i < 1500; i++) {
    const placed: Placed[] = [battery('A'), ...BACK, ...rollParts(dice, [...NETS, 'VIN', 'VIN'])];
    const { inPosition } = calculate(placed, { from: 'VIN', to: 'GND', ohm: LOAD_OHM, dropV: 0, oneWay: true });
    const [some, all] = [union(inPosition.map((at) => at.some)), union(inPosition.map((at) => at.all))];
    const counted = listLoadCurrents(BOARDS['kcomp-v2'], circuitOf(...placed), 500);
    const nets = [...counted.keys()].map((id) => id.slice(4));
    expect([...counted.values()].every((ma) => ma === 500)).toBe(true);
    expect(nets.filter((net) => !some.has(net)), `too many in ${JSON.stringify(placed)}`).toEqual([]);
    expect([...all].filter((net) => net !== 'GND' && !nets.includes(net)), `missing in ${JSON.stringify(placed)}`).toEqual([]);
    if (all.size > 0) withCurrent++;
  }
  expect(withCurrent).toBeGreaterThan(250);
});

it('the plus of a battery carries what its card says, whatever hangs on it', () => {
  const dice = createDice(1261);
  const nets = ['BAT', 'BAT', 'VIN', 'DC_IN', '5V', 'GND', 'X', 'Y'];
  const board = BOARDS['kcomp-v2'];
  const inputs = (board.powerInputs ?? []).map(({ plusPin }) => resolveBoardNet(board, plusPin).id);
  const BASE_MA = board.electrical.baseCurrentMa;
  const MINUS_WIRES: ReadonlyArray<Placed> = [['fuse', { '1': 'BACK', '2': 'GND' }], ['relay', { COM: 'GND', NO: 'BACK' }], ['nmos', { D: 'GND', S: 'BACK' }]];
  let [compared, exact] = [0, 0];
  for (let i = 0; i < 3000; i++) {
    const lamps = Array.from({ length: dice.below(4) }, () => terminal({ '1': dice.pick(nets)!, '2': dice.pick([...nets, 'GND', 'GND', 'GND'])! }, dice.pick([100, 200, 300])!));
    // The bridge would lead a load at 5 V to the minus of the battery past GND (#270)
    const parts = rollParts(dice, nets).filter(([id]) => id !== 'pnp' && id !== 'npn');
    const rolled = circuitOf(battery('BAT', 'BACK'), dice.pick(MINUS_WIRES)!, ...parts, ...lamps);
    // A lamp whose other wire is not drawn yet counts on the Shield, but not on the card
    const isClosed = (part: CircuitPartInstance): boolean => listLoadCircuits(rolled, loadAtConnector(part), ['NET_BAT', ...inputs], ['NET_GND', 'NET_BACK']).length > 0;
    const circuit = { ...rolled, parts: rolled.parts.filter((part) => loadMaOf(part) === 0 || isClosed(part)) };
    const boardMa = BASE_MA + listBoardLoads(board, circuit, []).reduce((sum, part) => sum + loadMaOf(part), 0);
    const [{ report, short }] = computeSupplyStatuses(board, circuit, boardMa, []);
    if (!report || short) continue;
    compared++;
    const counted = listLoadCurrents(board, circuit, boardMa);
    const text = JSON.stringify(circuit.parts.map(({ refDes, pinNets, params }) => [refDes, pinNets, params.loadMa]));
    const drawnMa = report.loadMa - report.ownMa;
    // A load at 5 V of the board whose way leads over a wire of the battery, too, counts twice there (#270)
    const mostMa = drawnMa + boardMa - BASE_MA;
    for (const net of ['NET_BAT', 'NET_BACK']) {
      expect(counted.get(net), `${net} in ${text}`).toBeGreaterThanOrEqual(drawnMa);
      expect(counted.get(net), `${net} in ${text}`).toBeLessThanOrEqual(mostMa);
    }
    if (counted.get('NET_BAT') === drawnMa && counted.get('NET_BACK') === drawnMa) exact++;
  }
  expect([compared > 250, exact > 0.95 * compared], `${exact} of ${compared}`).toEqual([true, true]);
});

it('several loads: a net gets the most that flows there in one of the positions', () => {
  const dice = createDice(262);
  let [compared, below] = [0, 0];
  for (let i = 0; i < 2000; i++) {
    const wires: Placed[] = [battery('A'), ...BACK, ...rollParts(dice)];
    // In a position that shorts a battery nothing runs. Which of the loads would, is not what this is about
    if (calculate(wires, { from: 'A', to: 'GND', ohm: LOAD_OHM, dropV: 0 }).canShort) continue;
    const loads = Array.from({ length: 5 }, () => rollLoad(dice, dice.pick([100, 200, 300])!))
      .map((load) => ({ ...load, ...calculate(wires, load.path) }))
      .filter(({ inPosition }) => inPosition.some(({ some }) => some.size > 0));
    if (loads.length < 2) continue;
    compared++;
    const placed = [...wires, ...loads.flatMap(({ lamps }) => lamps)];
    const counted = listLoadCurrents(BOARDS['kcomp-v2'], circuitOf(...placed), 0, loads.flatMap(({ servos }) => servos));
    const most = (net: string, kind: keyof Carrying): number =>
      Math.max(...loads[0].inPosition.map((_, at) => loads.reduce((sum, { inPosition, ma }) => sum + (inPosition[at][kind].has(net) ? ma : 0), 0)));
    for (const net of union(loads.flatMap(({ inPosition }) => inPosition.map(({ some }) => some)))) {
      if (net === 'GND') continue;
      const ma = counted.get(`NET_${net}`) ?? 0;
      const text = `${net} in ${JSON.stringify([placed, loads.map(({ path, ma: own }) => [path.from, path.to, own])])}`;
      expect(ma, `too little at ${text}`).toBeGreaterThanOrEqual(most(net, 'all'));
      expect(ma, `too much at ${text}`).toBeLessThanOrEqual(most(net, 'some'));
      if (ma < loads.reduce((sum, load) => sum + (load.inPosition.some(({ all }) => all.has(net)) ? load.ma : 0), 0)) below++;
    }
  }
  expect([compared > 200, below > 20], `${compared} ${below}`).toEqual([true, true]);
});
