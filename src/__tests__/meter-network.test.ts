// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The equations behind the voltages of a circuit (#236): Kirchhoff at every net, and circuits whose values can be worked out by hand
import { describe, expect, it } from 'vitest';
import { currentMaInto, solveNetwork, type CurrentPath, type Settled } from '../core/power/network';
import { createDice, type Dice } from './design-record/dice';

const FIXED = new Map([['NET_GND', 0], ['NET_5V', 5]]);
const resistor = (from: string, to: string, ohm: number): CurrentPath => ({ from, to, ohm, dropV: 0 });
const diode = (from: string, to: string, volts = 2): CurrentPath => ({ from, to, ohm: 12, dropV: volts, oneWay: true });
const source = (minus: string, plus: string, volts: number): CurrentPath => ({ from: minus, to: plus, ohm: 0.1, dropV: -volts });
const mosfet = (gate: string, drain: string, sourceNet: string): CurrentPath => ({ from: drain, to: sourceNet, ohm: 0.025, dropV: 0, gate: { plus: gate, minus: sourceNet, volts: 1.8 } });

/** In either direction. */
const currentMaOf = (path: CurrentPath, solution: Settled): number => Math.abs(currentMaInto(path.to, path, solution));
const solve = (paths: CurrentPath[], fixed: ReadonlyMap<string, number> = FIXED): Settled => {
  const solution = solveNetwork(paths, fixed);
  if ('undecided' in solution) throw new Error('not settled');
  return solution;
};

describe('circuits worked out by hand', () => {
  it('two LEDs in series share one current', () => {
    const paths = [resistor('NET_5V', 'K1', 330), diode('K1', 'K2'), diode('K2', 'NET_GND')];
    const solution = solve(paths);
    for (const path of paths) expect(currentMaOf(path, solution)).toBeCloseTo((1000 * (5 - 2 - 2)) / (330 + 12 + 12), 5);
    expect(solution.voltages.get('K2')).toBeCloseTo(2 + (12 * 1) / 354, 5);
  });

  it('nothing flows through an LED above a MOSFET that blocks, and the drain follows the anode', () => {
    const paths = [resistor('NET_5V', 'K1', 330), diode('K1', 'K2'), mosfet('NET_GND', 'K2', 'NET_GND')];
    const solution = solve(paths);
    for (const path of paths) expect(currentMaOf(path, solution)).toBeCloseTo(0, 5);
    expect(solution.voltages.get('K1')).toBeCloseTo(5, 5);
    expect(solution.voltages.get('K2')).toBeCloseTo(3, 5);
  });

  it('two LEDs side by side with one resistor: the one with less voltage takes the current', () => {
    const [red, blue] = [diode('K1', 'NET_GND', 2), diode('K1', 'NET_GND', 3)];
    const solution = solve([resistor('NET_5V', 'K1', 330), blue, red]);
    expect(currentMaOf(red, solution)).toBeCloseTo((1000 * 3) / 342, 6);
    expect(currentMaOf(blue, solution)).toBe(0);
  });

  it('a long chain of resistors settles exactly, large ones, too', () => {
    const nets = ['NET_5V', ...Array.from({ length: 49 }, (_, i) => `K${i + 1}`), 'NET_GND'];
    const solution = solve(nets.slice(1).map((net, i) => resistor(nets[i], net, 1000)));
    nets.forEach((net, i) => expect(solution.voltages.get(net)).toBeCloseTo(5 - i / 10, 3));
    expect(solve([resistor('NET_5V', 'K1', 1e6), resistor('K1', 'NET_GND', 1e6)]).voltages.get('K1')).toBeCloseTo(2.5, 3);
  });

  it('batteries in series add up, and one without a way to GND drives nothing', () => {
    const load = resistor('K2', 'NET_GND', 1000);
    const solution = solve([source('NET_GND', 'K1', 6), source('K1', 'K2', 6), load]);
    expect(solution.voltages.get('K2')).toBeCloseTo(12 * (1000 / 1000.2), 6);
    expect(currentMaOf(load, solution)).toBeCloseTo(12 / 1.0002, 6);

    const alone = [source('K1', 'K2', 9), resistor('K2', 'NET_GND', 1000)];
    expect(currentMaOf(alone[1], solve(alone))).toBeCloseTo(0, 5);
  });

  it('a source on a rail does not move the rail', () => {
    expect(solve([source('NET_GND', 'NET_5V', 4.5)]).voltages.get('NET_5V')).toBe(5);
  });

  it('one MOSFET switches the next', () => {
    const inverters = (input: string): CurrentPath[] => [
      mosfet('K2', 'K3', 'NET_GND'), resistor('NET_5V', 'K3', 1000), // the last one stands first
      mosfet('K1', 'K2', 'NET_GND'), resistor('NET_5V', 'K2', 1000),
      mosfet(input, 'K1', 'NET_GND'), resistor('NET_5V', 'K1', 1000)
    ];
    for (const [input, output] of [['NET_5V', 0], ['NET_GND', 5]] as const) expect(solve(inverters(input)).voltages.get('K3')).toBeCloseTo(output, 3);
  });

  it('names the MOSFET that is neither on nor off: load at the source, or a drain that acts on its own gate', () => {
    const follower = mosfet('NET_5V', 'NET_5V', 'K1');
    expect(solveNetwork([follower, resistor('K1', 'NET_GND', 330)], FIXED)).toEqual({ undecided: follower });
    for (const feedback of [mosfet('K1', 'K1', 'NET_GND'), mosfet('K2', 'K1', 'NET_GND')]) {
      expect(solveNetwork([resistor('NET_5V', 'K1', 1000), resistor('K1', 'K2', 1000), feedback], FIXED)).toEqual({ undecided: feedback });
    }
  });
});

/** Up to 14 parts between eight nets, wired by chance. */
function randomPaths(dice: Dice, withMosfets: boolean): CurrentPath[] {
  const nets = ['NET_GND', 'NET_5V', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6'];
  return Array.from({ length: 3 + dice.below(12) }, () => {
    const from = dice.pick(nets)!;
    const to = dice.pick(nets.filter((n) => n !== from))!;
    const kind = dice.below(withMosfets ? 8 : 7);
    if (kind < 3) return resistor(from, to, dice.pick([1, 47, 330, 10_000, 1e6])!);
    if (kind < 6) return diode(from, to, dice.pick([0.35, 0.7, 2, 3])!);
    return kind === 6 ? source(from, to, dice.pick([1.5, 6, 12])!) : mosfet(dice.pick(nets)!, from, to);
  });
}

describe('500 circuits wired by chance', () => {
  it('at every net as much current comes in as goes out, and every diode and MOSFET is as its voltage wants it', () => {
    let undecided = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const paths = randomPaths(createDice(seed), true);
      const solution = solveNetwork(paths, FIXED);
      if ('undecided' in solution) {
        expect(solution.undecided.gate, `${seed}`).toBeDefined();
        undecided++;
        continue;
      }
      const { voltages, conducting } = solution;
      const sums = new Map<string, number>();
      for (const { from, to, ohm, dropV, oneWay } of conducting) {
        const amps = (voltages.get(from)! - voltages.get(to)! - dropV) / ohm;
        if (oneWay) expect(amps, `${seed}`).toBeGreaterThan(-1e-12);
        sums.set(from, (sums.get(from) ?? 0) - amps);
        sums.set(to, (sums.get(to) ?? 0) + amps);
      }
      for (const [net, amps] of sums) if (!FIXED.has(net)) expect(Math.abs(amps), `${seed} ${net}`).toBeLessThan(1e-8);
      for (const path of paths) {
        const { from, to, dropV, oneWay, gate } = path;
        const at = (net: string): number => voltages.get(net) ?? 0;
        if (oneWay && !conducting.has(path)) expect(at(from) - at(to), `${seed}`).toBeLessThan(dropV + 1e-9);
        if (gate) expect(conducting.has(path), `${seed}`).toBe(at(gate.plus) - at(gate.minus) > gate.volts);
        if (!oneWay && !gate) expect(conducting.has(path)).toBe(true);
      }
    }
    expect(undecided).toBeLessThan(50);
  });

  it('without a MOSFET there is always one solution, whatever order the parts stand in', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const paths = randomPaths(createDice(seed), false);
      const [there, back] = [solve(paths), solve([...paths].reverse())];
      for (const [net, volts] of there.voltages) expect(back.voltages.get(net) ?? 0, `${seed} ${net}`).toBeCloseTo(volts, 6);
    }
  });
});
