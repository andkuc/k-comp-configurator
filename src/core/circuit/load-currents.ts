// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a motor or a lamp at a connector: from its supply to the connector, and home to GND (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { findWay, isSourcePart, LEAD_STEPS, type StepTable } from '../power';
import { getDiscretePartDef } from './parts-registry';
import { loadMaOf } from './power-parts';

type Steps = StepTable<unknown>;

const GND = 'NET_GND';
/** A resistor that would lose more than this is not on the way of a load: a shunt carries a motor, a gate resistor or a pull-up does not. */
const MAX_RESISTOR_V = 5;

const oneWay = (from: string, to: string): Steps[string] => ({ pinNets }, net) => (pinNets[from] === net ? [{ to: pinNets[to], stage: null }] : []);

/** Contacts and coils do not ask for the direction. */
function bothWays(...pairs: ReadonlyArray<readonly [string, string]>): Steps[string] {
  const ways = pairs.flatMap(([a, b]) => [oneWay(a, b), oneWay(b, a)]);
  return (part, net) => ways.flatMap((way) => way(part, net));
}

/** Everything a load can hang on: the parts of a lead, and those that switch it. */
const LOAD_STEPS: Steps = {
  ...LEAD_STEPS,
  lm317: oneWay('IN', 'OUT'),
  nmos: oneWay('D', 'S'),
  npn: oneWay('C', 'E'),
  pnp: oneWay('E', 'C'),
  button: bothWays(['1', '2']),
  inductor: bothWays(['1', '2']),
  relay: bothWays(['COM', 'NO'], ['COM', 'NC'], ['COM1', 'NO1'], ['COM1', 'NC1'], ['COM2', 'NO2'], ['COM2', 'NC2'])
};
const throughResistor = bothWays(['1', '2']);

const stepsFor = (ma: number): Steps => ({
  ...LOAD_STEPS,
  resistor: (part, net) => ((ma / 1000) * Number(part.params.resistanceOhm) <= MAX_RESISTOR_V ? throughResistor(part, net) : [])
});

const netsOf = (part: CircuitPartInstance): string[] => Object.values(part.pinNets);

/** The nets on the shortest way from one of `starts` to one of `ends`, both included, and none when there is no way. */
function netsBetween(circuit: CircuitDocument, starts: ReadonlyArray<string>, steps: Steps, ends: ReadonlyArray<string>): string[] {
  const ways = starts.flatMap((start) => {
    const way = findWay(circuit, start, steps, (net) => ends.includes(net) || undefined);
    return way ? [[start, ...way.nets]] : [];
  });
  return ways.sort((a, b) => a.length - b.length)[0] ?? [];
}

/**
 * Where the current for a connector can come from, the surest first: a battery, an adapter or the board, then a connector with
 * GND where a power supply plugs in, then any other connector without a load. Last the connector itself, when the supply comes in
 * at one of its pins and leaves at another. On a single pin it does not: its current stays outside, between supply and load.
 */
function listFeeds(circuit: CircuitDocument, connector: CircuitPartInstance): string[][] {
  const isConnector = (p: CircuitPartInstance): boolean => getDiscretePartDef(p.partDefId, circuit.customParts)?.modelKind === 'connector';
  const others = circuit.parts.filter((p) => p !== connector && isConnector(p) && loadMaOf(p) === 0).map(netsOf);
  const sure = [
    ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['+'] ?? []),
    ...circuit.nets.filter((n) => n.scope === 'board' && n.kind === 'power').map((n) => n.id)
  ];
  const plugs = others.filter((nets) => nets.includes(GND)).flat();
  const passing = netsOf(connector).filter((net, i, all) => all.indexOf(net) !== i);
  return [sure, plugs, others.flat(), passing].map((nets) => nets.filter((net) => net !== GND));
}

/** The nets the current of a load passes, from the supply to its connector and from there to GND. */
function netsOnTheWay(circuit: CircuitDocument, connector: CircuitPartInstance): Set<string> {
  const steps = stepsFor(loadMaOf(connector));
  const poles = [...new Set(netsOf(connector))].filter((net) => net !== GND);
  const homes = [GND, ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['-'] ?? [])];
  const feeds = listFeeds(circuit, connector).find((nets) => netsBetween(circuit, nets, steps, poles).length > 0) ?? [];
  return new Set(poles.flatMap((pole) => {
    // A pole that is not switched is plus or minus for good. Only one behind a transistor or a relay can be both, to turn a motor round
    const plus = netsBetween(circuit, feeds, LEAD_STEPS, [pole]);
    if (plus.length) return plus;
    const minus = netsBetween(circuit, [pole], LEAD_STEPS, homes);
    if (minus.length) return minus;
    return [...netsBetween(circuit, feeds, steps, [pole]), ...netsBetween(circuit, [pole], steps, homes)];
  }));
}

/**
 * The current (mA) of every net on the way of a load. A pole without such a way, like the data line of an LED strip, carries
 * nothing of it. Of a net of the board nobody knows which of its traces is on the way, so those are left out, as in `listOwnSupplyNets()`.
 */
export function listLoadCurrents(circuit: CircuitDocument): Map<string, number> {
  const ofBoard = new Set(circuit.nets.filter((n) => n.scope === 'board').map((n) => n.id));
  const out = new Map<string, number>();
  for (const connector of circuit.parts) {
    const ma = loadMaOf(connector);
    if (ma === 0) continue;
    for (const net of netsOnTheWay(circuit, connector)) if (!ofBoard.has(net)) out.set(net, (out.get(net) ?? 0) + ma);
  }
  return out;
}
