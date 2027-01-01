// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which nets carry the current of the board, of a servo, a motor or a lamp: from its supply to the load, and home to the supply (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance, SupplyLoad } from '../../types';
import { FIXED_RAIL_IDS, isSupplyNetId, resolveBoardNet } from '../board-nets';
import {
  dropSpare, listHomes, listLoadCircuits, listSourceCircuits, listSupplies, listWaysHome, listWaysTo, loadAtConnector, loadMaOf, loadOfModule, peakMaOf,
  type Draw, type Load, type LoadCircuit, type LoadSupplies, type LoadSupply, type Positions
} from '../power';

const GND = 'NET_GND';

/** What the current passes in one position of the switches, from one pole of the load to another. */
interface Passed {
  readonly nets: ReadonlyArray<string>;
  readonly positions: Positions;
}

/** With the nets of its two poles. Of several between the same two, some may be spare. */
type Route = Passed & { readonly poles: string };

/** What draws current, and where it flows. */
interface Passing {
  readonly ma: number;
  readonly passed: ReadonlyArray<Passed>;
}

const toRoute = ({ plus, minus, poles, positions }: LoadCircuit): Route =>
  ({ nets: [...plus.from.nets, ...plus.nets, ...minus.nets, ...minus.to.nets], poles, positions });

/** What the current of a load passes, for every position of the switches in which it flows. `connector` is the part it hangs on, if it does. */
function listPassed(circuit: CircuitDocument, load: Load, { sources, rails, guesses }: LoadSupplies, connector?: CircuitPartInstance): ReadonlyArray<Passed> {
  /** Every supply that is drawn can feed the load alone. A guess counts only in the positions in which nothing surer feeds it. */
  const fromSupplies = (ofSources: ReadonlyArray<Route>, listFrom: (supply: LoadSupply) => Route[]): ReadonlyArray<Route> => guesses.reduce(
    (sure, group) => [...sure, ...dropSpare(group.flatMap(listFrom).sort((a, b) => a.nets.length - b.nets.length), sure)],
    [...ofSources, ...rails.flatMap(listFrom)]
  );
  const listClosed = ({ feeds, homes }: LoadSupply): Route[] => listLoadCircuits(circuit, load, feeds, homes).map(toRoute);
  const closed = fromSupplies(
    sources.flatMap((source) => (connector ? listSourceCircuits(circuit, connector, source.feeds, source.homes).map(toRoute) : listClosed(source))),
    listClosed
  );
  if (closed.length > 0) return closed;
  // One wire of the load is not drawn here. The part of the way that is here carries its current all the same.
  const listFed = ({ feeds }: LoadSupply): Route[] => listWaysTo(circuit, load, feeds).map(({ from, nets, to, positions }) => ({ nets: [...from.nets, ...nets], poles: to.net, positions }));
  const fed = fromSupplies(sources.flatMap(listFed), listFed);
  return fed.length > 0 ? fed : listWaysHome(circuit, load, listHomes(circuit));
}

/** The board itself: every source that leads to one of its inputs feeds it. No guesses here, because USB can always do that. */
function passedByBoard(board: BoardProfile, circuit: CircuitDocument, boardMa: number, { sources }: LoadSupplies): Passing {
  const inputs = (board.powerInputs ?? []).map(({ plusPin }) => resolveBoardNet(board, plusPin).id);
  const load: Load = { ma: boardMa, plusNets: [...new Set(inputs)], minusNets: [GND] };
  // Only from the plus of the source: what the board has behind an input, it feeds itself
  const passed = sources.flatMap(({ feeds, homes }) => listLoadCircuits(circuit, load, feeds.filter(({ nets }) => nets.length === 0), homes).map(toRoute));
  return { ma: boardMa, passed };
}

/**
 * Whether the net can say how much it carries. 5 V, 3.3 V, GND and the signals of the board cannot: nobody knows which of their traces
 * is on the way, and the one of a sensor would have to be as wide as that of a motor. `VIN` and the jack only pass on what a source delivers.
 */
const hasCurrent = ({ id, scope }: CircuitNetDef): boolean => scope !== 'board' || (isSupplyNetId(id) && !FIXED_RAIL_IDS.includes(id));

/**
 * The current (mA) of every net on the way of loads: of the board, which draws `boardMa` with all that hangs on it, at a connector, or at
 * one of the `modules` with a supply of their own. It is the most that flows there at the same time. A pole without such a way, like the
 * data line of an LED strip, carries nothing of it.
 */
export function listLoadCurrents(board: BoardProfile, circuit: CircuitDocument, boardMa: number, modules: ReadonlyArray<SupplyLoad> = []): Map<string, number> {
  const supplies = listSupplies(board, circuit, modules);
  const passing: Passing[] = [
    passedByBoard(board, circuit, boardMa, supplies),
    ...circuit.parts.filter((part) => loadMaOf(part) > 0).map((part) => ({ ma: loadMaOf(part), passed: listPassed(circuit, loadAtConnector(part), listSupplies(board, circuit, modules, part), part) })),
    ...modules.map(loadOfModule).filter(({ ma }) => ma > 0).map((load) => ({ ma: load.ma, passed: listPassed(circuit, load, supplies) }))
  ];
  const drawsAt = (net: string): Draw[] => passing
    .map(({ ma, passed }) => ({ ma, runs: passed.filter(({ nets }) => nets.includes(net)).map(({ positions }) => positions) }));
  const currents = circuit.nets.filter(hasCurrent).map(({ id }) => [id, peakMaOf(drawsAt(id))] as const);
  return new Map(currents.filter(([, ma]) => ma > 0));
}
