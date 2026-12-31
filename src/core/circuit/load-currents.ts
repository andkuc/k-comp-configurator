// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a motor or a lamp at a connector: from its supply to the connector, and home to the supply (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, SupplyLoad } from '../../types';
import { dropSpare, listHomes, listLoadCircuits, listSupplies, listWaysHome, listWaysTo, loadMaOf, type LoadSupply, type Positions } from '../power';

/** What the current passes in one position of the switches, from one pole of the load to another. */
interface Passed {
  readonly nets: ReadonlyArray<string>;
  readonly poles: string;
  readonly positions: Positions;
}

/** The nets the current of a load passes, in every position of the switches in which it flows. */
function netsOnTheWay(circuit: CircuitDocument, connector: CircuitPartInstance, loads: ReadonlyArray<SupplyLoad>): Set<string> {
  const { drawn, guesses } = listSupplies(circuit, connector, loads);
  /** Every supply that is drawn can feed the load alone. A guess counts only in the positions in which nothing surer feeds it. */
  const fromSupplies = (listPassed: (supply: LoadSupply) => Passed[]): Passed[] => guesses.reduce(
    (sure, group) => [...sure, ...dropSpare(group.flatMap(listPassed).sort((a, b) => a.nets.length - b.nets.length), sure)],
    drawn.flatMap(listPassed)
  );
  const closed = fromSupplies((supply) => listLoadCircuits(circuit, connector, [supply.plus], supply.homes)
    .map(({ plus, minus, poles, positions }) => ({ nets: [...plus.nets, ...minus.nets, ...minus.to.nets], poles, positions })));
  if (closed.length > 0) return new Set(closed.flatMap(({ nets }) => nets));
  // One wire of the load is not drawn here. The part of the way that is here carries its current all the same.
  const fed = fromSupplies(({ plus }) => listWaysTo(circuit, connector, [plus]).map(({ nets, to, positions }) => ({ nets, poles: to.net, positions })));
  return new Set((fed.length > 0 ? fed : listWaysHome(circuit, connector, listHomes(circuit))).flatMap(({ nets }) => nets));
}

/**
 * The current (mA) of every net on the way of a load. A pole without such a way, like the data line of an LED strip, carries
 * nothing of it. Of a net of the board nobody knows which of its traces is on the way, so those are left out, as in `listOwnSupplyNets()`.
 */
export function listLoadCurrents(circuit: CircuitDocument, loads: ReadonlyArray<SupplyLoad> = []): Map<string, number> {
  const ofBoard = new Set(circuit.nets.filter((n) => n.scope === 'board').map((n) => n.id));
  const out = new Map<string, number>();
  for (const connector of circuit.parts) {
    const ma = loadMaOf(connector);
    if (ma === 0) continue;
    for (const net of netsOnTheWay(circuit, connector, loads)) if (!ofBoard.has(net)) out.set(net, (out.get(net) ?? 0) + ma);
  }
  return out;
}
