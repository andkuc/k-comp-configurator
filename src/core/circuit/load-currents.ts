// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a servo, a motor or a lamp: from its supply to the load, and home to the supply (100% DOM-Free)
import type { CircuitDocument, SupplyLoad } from '../../types';
import {
  dropSpare, listHomes, listLoadCircuits, listSupplies, listWaysHome, listWaysTo, loadAtConnector, loadMaOf, loadOfModule,
  type Load, type LoadSupplies, type LoadSupply, type Positions
} from '../power';

/** What the current passes in one position of the switches, from one pole of the load to another. */
interface Passed {
  readonly nets: ReadonlyArray<string>;
  readonly poles: string;
  readonly positions: Positions;
}

/** The nets the current of a load passes, in every position of the switches in which it flows. */
function netsOnTheWay(circuit: CircuitDocument, load: Load, { drawn, guesses }: LoadSupplies): Set<string> {
  /** Every supply that is drawn can feed the load alone. A guess counts only in the positions in which nothing surer feeds it. */
  const fromSupplies = (listPassed: (supply: LoadSupply) => Passed[]): Passed[] => guesses.reduce(
    (sure, group) => [...sure, ...dropSpare(group.flatMap(listPassed).sort((a, b) => a.nets.length - b.nets.length), sure)],
    drawn.flatMap(listPassed)
  );
  const closed = fromSupplies((supply) => listLoadCircuits(circuit, load, [supply.plus], supply.homes)
    .map(({ plus, minus, poles, positions }) => ({ nets: [...plus.nets, ...minus.nets, ...minus.to.nets], poles, positions })));
  if (closed.length > 0) return new Set(closed.flatMap(({ nets }) => nets));
  // One wire of the load is not drawn here. The part of the way that is here carries its current all the same.
  const fed = fromSupplies(({ plus }) => listWaysTo(circuit, load, [plus]).map(({ nets, to, positions }) => ({ nets, poles: to.net, positions })));
  return new Set((fed.length > 0 ? fed : listWaysHome(circuit, load, listHomes(circuit))).flatMap(({ nets }) => nets));
}

/**
 * The current (mA) of every net on the way of a load, at a connector or at one of the `modules` with a supply of their own. A pole
 * without such a way, like the data line of an LED strip, carries nothing of it. Of a net of the board nobody knows which of its
 * traces is on the way, so those are left out, as in `listOwnSupplyNets()`.
 */
export function listLoadCurrents(circuit: CircuitDocument, modules: ReadonlyArray<SupplyLoad> = []): Map<string, number> {
  const ofBoard = new Set(circuit.nets.filter((n) => n.scope === 'board').map((n) => n.id));
  const suppliesOfModules = listSupplies(circuit, modules);
  const loads: Array<readonly [Load, LoadSupplies]> = [
    ...circuit.parts.filter((part) => loadMaOf(part) > 0).map((part) => [loadAtConnector(part), listSupplies(circuit, modules, part)] as const),
    ...modules.map((module) => [loadOfModule(module), suppliesOfModules] as const).filter(([{ ma }]) => ma > 0)
  ];
  const out = new Map<string, number>();
  for (const [load, supplies] of loads) {
    for (const net of netsOnTheWay(circuit, load, supplies)) if (!ofBoard.has(net)) out.set(net, (out.get(net) ?? 0) + load.ma);
  }
  return out;
}
