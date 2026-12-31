// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the fixed regulators of a circuit make at most: it follows from the highest voltage at their inputs (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { loadMaOf } from './connector-loads';
import { feedPath, isSource, isWired, kindOfPart, type Passage } from './part-paths';
import { readRegulator } from './steps';
import { voltageBehind } from './supply-report';
import { walk, type Step } from './ways';

const GND = 'NET_GND';

/** The most an LM78xx takes at its input, by its data sheet. */
const MOST_INPUT_V = 35;
/** With more than this it is no lead: a shunt and a diode pass a supply on, a pull-up and the coil of a relay do not. */
const MAX_LEAD_OHM = 50;
/** Nobody knows what these bring or pass on: a plug, a chip, an LM317. */
const UNKNOWN_INSIDE: ReadonlyArray<string> = ['connector', 'ic-generic', 'opamp', 'regulator'];

/** Every net that a battery, an adapter or a rail of the board leads to. No way needs a switch in both of its positions. */
function listFed(wiring: ReadonlyArray<Passage>, rails: ReadonlyMap<string, number>): Set<string> {
  const leads = wiring.filter((passage) => !isSource(passage) && passage.ohm <= MAX_LEAD_OHM);
  const stepsAt = (net: string): Array<Step<null> & { readonly to: string }> => (net === GND ? [] : leads
    .filter(({ from, to, oneWay }) => from === net || (to === net && !oneWay))
    .map(({ from, to, part, closedIn }) => ({ to: from === net ? to : from, stage: null, ...(part && closedIn !== undefined ? { needs: { partId: part.id, at: closedIn } } : {}) })));
  const starts = [...rails.keys(), ...wiring.filter(isSource).map(({ to }) => to)];
  return new Set(starts.flatMap((start) => walk(start, stepsAt)).map(({ end }) => end));
}

/** Where a supply can come in that nobody drew: `VIN` and the jack of the board, and the parts nobody knows the inside of. */
function listOpenEnds(circuit: CircuitDocument): string[] {
  const inputs = circuit.nets.filter(({ scope, kind }) => scope === 'board' && kind === 'power').map(({ id }) => id);
  const isUnknown = (part: CircuitPartInstance): boolean => UNKNOWN_INSIDE.includes(kindOfPart(circuit, part.partDefId)) && loadMaOf(part) === 0 && !readRegulator(part);
  return [...new Set([...inputs, ...circuit.parts.filter(isUnknown).flatMap(({ pinNets }) => Object.values(pinNets))])];
}

/**
 * The regulators as sources at their outputs. `highestAt` says how much voltage can arrive at a net while `feeds` help, and may stop
 * its search at `enoughV`. A supply nobody drew counts as strong enough for every regulator, because that is the safe assumption, but
 * only where nothing drawn leads to.
 */
export function listRegulated(
  circuit: CircuitDocument,
  drawn: ReadonlyArray<Passage>,
  rails: ReadonlyMap<string, number>,
  highestAt: (netId: string, feeds: ReadonlyArray<Passage>, enoughV: number) => number
): Passage[] {
  const regulators = circuit.parts.flatMap((part) => {
    const stage = readRegulator(part);
    const { IN, OUT } = part.pinNets;
    return stage && IN && OUT ? [{ part, stage, input: IN, output: OUT }] : [];
  });
  if (regulators.length === 0) return [];
  const through = regulators.map(({ input, output }): Passage => ({ from: input, to: output, ohm: 0, dropV: 0, oneWay: true }));
  const fed = listFed([...drawn, ...through], rails);
  const outside = listOpenEnds(circuit).filter((net) => !fed.has(net)).map((net) => feedPath(net, MOST_INPUT_V));
  let made: Passage[] = [];
  // A regulator can feed the next one, so every round gets one further along the row.
  regulators.forEach(() => {
    made = regulators.map(({ part, stage, input, output }) => {
      const inputV = highestAt(input, [...outside, ...made], stage.outV + stage.dropoutV);
      return { ...feedPath(output, voltageBehind(stage, inputV, 0)), part };
    });
  });
  return made.filter(isWired);
}
