// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a servo, a motor or a lamp: from its supply to the load, and home to the supply (100% DOM-Free)
import type { CircuitDocument, SupplyLoad } from '../../types';
import {
  dropSpare, listHomes, listLoadCircuits, listSupplies, listWaysHome, listWaysTo, loadAtConnector, loadMaOf, loadOfModule, peakMaOf,
  type Draw, type Load, type LoadSupplies, type LoadSupply, type Positions
} from '../power';

/** What the current passes in one position of the switches, from one pole of the load to another. */
interface Passed {
  readonly nets: ReadonlyArray<string>;
  readonly positions: Positions;
}

/** With the nets of its two poles. Of several between the same two, some may be spare. */
type Route = Passed & { readonly poles: string };

/** What the current of a load passes, for every position of the switches in which it flows. */
function listPassed(circuit: CircuitDocument, load: Load, { drawn, guesses }: LoadSupplies): ReadonlyArray<Passed> {
  /** Every supply that is drawn can feed the load alone. A guess counts only in the positions in which nothing surer feeds it. */
  const fromSupplies = (listFrom: (supply: LoadSupply) => Route[]): Route[] => guesses.reduce(
    (sure, group) => [...sure, ...dropSpare(group.flatMap(listFrom).sort((a, b) => a.nets.length - b.nets.length), sure)],
    drawn.flatMap(listFrom)
  );
  const closed = fromSupplies((supply) => listLoadCircuits(circuit, load, [supply.plus], supply.homes)
    .map(({ plus, minus, poles, positions }) => ({ nets: [...plus.nets, ...minus.nets, ...minus.to.nets], poles, positions })));
  if (closed.length > 0) return closed;
  // One wire of the load is not drawn here. The part of the way that is here carries its current all the same.
  const fed = fromSupplies(({ plus }) => listWaysTo(circuit, load, [plus]).map(({ nets, to, positions }) => ({ nets, poles: to.net, positions })));
  return fed.length > 0 ? fed : listWaysHome(circuit, load, listHomes(circuit));
}

/**
 * The current (mA) of every net on the way of loads, at a connector or at one of the `modules` with a supply of their own: the most
 * that flows there at the same time. A pole without such a way, like the data line of an LED strip, carries nothing of it. Of a net
 * of the board nobody knows which of its traces is on the way, so those are left out, as in `listOwnSupplyNets()`.
 */
export function listLoadCurrents(circuit: CircuitDocument, modules: ReadonlyArray<SupplyLoad> = []): Map<string, number> {
  const ofBoard = new Set(circuit.nets.filter((n) => n.scope === 'board').map((n) => n.id));
  const suppliesOfModules = listSupplies(circuit, modules);
  const loads: Array<readonly [Load, LoadSupplies]> = [
    ...circuit.parts.filter((part) => loadMaOf(part) > 0).map((part) => [loadAtConnector(part), listSupplies(circuit, modules, part)] as const),
    ...modules.map((module) => [loadOfModule(module), suppliesOfModules] as const).filter(([{ ma }]) => ma > 0)
  ];
  const passing = loads.map(([load, supplies]) => ({ ma: load.ma, passed: listPassed(circuit, load, supplies) }));
  const onTheWay = new Set(passing.flatMap(({ passed }) => passed.flatMap(({ nets }) => nets)).filter((net) => !ofBoard.has(net)));
  const drawsAt = (net: string): Draw[] => passing
    .map(({ ma, passed }) => ({ ma, runs: passed.filter(({ nets }) => nets.includes(net)).map(({ positions }) => positions) }));
  return new Map([...onTheWay].map((net) => [net, peakMaOf(drawsAt(net))]));
}
