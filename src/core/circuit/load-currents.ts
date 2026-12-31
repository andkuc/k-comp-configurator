// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a motor or a lamp at a connector: from its supply to the connector, and home to GND (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { isFedFrom, listFeeds, listHomes, listPoleWays, loadMaOf } from '../power';

/** The nets the current of a load passes, from the supply to its connector and from there to GND. */
function netsOnTheWay(circuit: CircuitDocument, connector: CircuitPartInstance): Set<string> {
  const feeds = listFeeds(circuit, connector).find((nets) => isFedFrom(circuit, connector, nets)) ?? [];
  return new Set(listPoleWays(circuit, connector, feeds, listHomes(circuit)).flatMap(({ plus, minus }) => [...(plus[0]?.nets ?? []), ...(minus[0]?.nets ?? [])]));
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
