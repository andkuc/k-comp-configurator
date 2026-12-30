// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of a motor or a lamp at a connector: from its supply to the connector, and home to GND (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { isFedFrom, isSourcePart, listPoleWays, loadMaOf } from '../power';
import { getDiscretePartDef } from './parts-registry';

const GND = 'NET_GND';

const netsOf = (part: CircuitPartInstance): string[] => Object.values(part.pinNets);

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
  const homes = [GND, ...circuit.parts.filter(isSourcePart).flatMap((p) => p.pinNets['-'] ?? [])];
  const feeds = listFeeds(circuit, connector).find((nets) => isFedFrom(circuit, connector, nets)) ?? [];
  return new Set(listPoleWays(circuit, connector, feeds, homes).flatMap(({ plus, minus }) => [...(plus?.nets ?? []), ...(minus?.nets ?? [])]));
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
