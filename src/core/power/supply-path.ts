// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Where the two wires of a battery or an adapter lead: to the board, to servos and motor drivers, or to a part behind which nobody calculates (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance, SupplyLeadState, SupplyLoad, SupplyStage } from '../../types';
import { findInputAt, FIXED_RAIL_IDS, isSupplyNetId, listInputsBehind, resolveBoardNet } from '../board-nets';
import { findSourceConnector } from './connectors';
import { followWire, listPartsAt, type Link, type Wire, type WirePoint } from './lead-wire';
import { isSourcePart } from './source';

const GND = 'NET_GND';

/** How a source feeds something. */
export interface Lead {
  /** What the current passes on its way there, what is on the board included, and on its way home. */
  readonly plusWay: ReadonlyArray<Link>;
  readonly homeWay: ReadonlyArray<Link>;
  /** All parts on both ways. */
  readonly stages: ReadonlyArray<SupplyStage>;
}

/** A servo or a motor driver the source feeds. */
export interface LoadLead extends Lead {
  readonly load: SupplyLoad;
  /** False when its ground pin hangs on a net that leads neither to the minus of the source nor to GND. */
  readonly hasWayBack: boolean;
}

/** As a `Lead` it is the one to the board, or to the first load while the source does not feed the board. */
export interface SupplyLead extends Lead {
  readonly state: SupplyLeadState;
  /** The input of the board it feeds. */
  readonly input?: BoardPowerInput;
  /** The rail of the board it feeds instead, although that is no input (3.3 V). */
  readonly railId?: string;
  readonly loads: ReadonlyArray<LoadLead>;
  /** False when the minus wire is missing: board and modules have no ground in common with the source. */
  readonly hasCommonGnd: boolean;
  /** Where the app stops to calculate: parts that belong to no lead, or a signal pin. */
  readonly stopsAt: ReadonlyArray<string>;
  /** Only when the state is `short`: the parts between plus and minus, none when a wire joins them. */
  readonly shortOver: ReadonlyArray<string>;
}

const leadOver = (plusWay: ReadonlyArray<Link>, homeWay: ReadonlyArray<Link> = []): Lead =>
  ({ plusWay, homeWay, stages: [...plusWay, ...homeWay].flatMap(({ stages }) => stages) });
const NO_LEAD = { ...leadOver([]), loads: [], hasCommonGnd: true, stopsAt: [], shortOver: [] } as const;

const listRefs = (way: ReadonlyArray<Link>): string[] => way.flatMap(({ part }) => part?.refDes ?? []);

/** The parts of the lead by name, each once. What is on the board nobody has to fit. */
export const leadRefsOf = (lead: SupplyLead): string[] =>
  [...new Set([lead, ...lead.loads].flatMap(({ plusWay, homeWay }) => listRefs([...plusWay, ...homeWay])))];

/** What the board has between an input and another one behind it, like D2 between the jack and `VIN`. What hangs on 5 V is part of the board. */
const listBoardLinks = (board: BoardProfile): Link[] => (board.powerInputs ?? []).flatMap((input) => {
  const from = resolveBoardNet(board, input.plusPin).id;
  return listInputsBehind(board, input).filter(({ netId }) => !FIXED_RAIL_IDS.includes(netId)).map(({ netId: to, passed: stages }): Link => ({ from, to, stages }));
});

/** The ground pins of a module are one point. */
const listGroundLinks = (loads: ReadonlyArray<SupplyLoad>): Link[] =>
  loads.flatMap(({ groundNets }) => groundNets.flatMap((from) => groundNets.filter((to) => to !== from).map((to): Link => ({ from, to, stages: [] }))));

/** The parts that join plus and minus without anything that draws current, `null` when they are apart. */
function findShort(plus: Wire, minus: Wire): string[] | null {
  for (const [net, way] of plus.reached) {
    const home = minus.reached.get(net);
    // Two contacts of one switch are never closed together
    if (home && !way.some(({ part }) => part && home.some((link) => link.part === part))) return [...listRefs(way), ...listRefs(home).reverse()];
  }
  return null;
}

/** True for a signal pin: there a lead ends, and what hangs on the pin belongs to the program. */
const isSignalNet = ({ scope, kind }: CircuitNetDef): boolean => scope === 'board' && kind !== 'power' && kind !== 'gnd';

/** Where the plus wire ends at something the app does not calculate. What hangs on 5 V and 3.3 V hangs on the board. */
function findStops(circuit: CircuitDocument, source: CircuitPartInstance, points: ReadonlyArray<WirePoint>): string[] {
  const own = points.filter(({ net, way }) => ![net, ...way.map(({ from }) => from)].some((id) => id === GND || FIXED_RAIL_IDS.includes(id))).map(({ net }) => net);
  const signals = circuit.nets.filter((net) => isSignalNet(net) && own.includes(net.id));
  const inLead = new Set(own.filter((net) => !signals.some(({ id }) => id === net)));
  const plug = findSourceConnector(circuit, source);
  const parts = listPartsAt(circuit, points, inLead).filter((part) => part !== source && part !== plug);
  return [...parts.map(({ refDes }) => refDes), ...signals.map(({ label }) => label)];
}

/** What lies between the minus wire and GND, when the wire does not get there by itself: a transistor, a shunt, a second battery. */
const findStopsAtMinus = (circuit: CircuitDocument, source: CircuitPartInstance, { points }: Wire): string[] =>
  (points.some(({ net }) => net === GND) ? [] : listPartsAt(circuit, points, new Set(points.map(({ net }) => net))))
    .filter((part) => part !== source && Object.values(part.pinNets).includes(GND)).map(({ refDes }) => refDes);

/** Where the two wires of a source lead. `loads` are the module pins that hang on nets of the circuit. */
export function traceSupplyLead(board: BoardProfile, circuit: CircuitDocument, part: CircuitPartInstance, loads: ReadonlyArray<SupplyLoad> = []): SupplyLead {
  const { '+': plusNet, '-': minusNet } = part.pinNets;
  const [boardLinks, groundLinks] = [listBoardLinks(board), listGroundLinks(loads)];
  const plus = followWire(circuit, '+', plusNet, boardLinks);
  const minus = followWire(circuit, '-', minusNet, groundLinks);
  const shortOver = findShort(plus, minus);
  if (shortOver) return { ...NO_LEAD, state: 'short', shortOver };

  const isGround = (net: string): boolean => net === GND || loads.some(({ groundNets }) => groundNets.includes(net));
  const isFed = (net: string): boolean => isSupplyNetId(net) || loads.some(({ netId }) => netId === net);
  const [fromPlus, fromMinus] = [followWire(circuit, '-', plusNet, groundLinks), followWire(circuit, '+', minusNet, boardLinks)];
  if ([...fromPlus.reached.keys()].some(isGround) && [...fromMinus.reached.keys()].some(isFed)) return { ...NO_LEAD, state: 'reversed' };

  const stopsAtMinus = findStopsAtMinus(circuit, part, minus);
  if (stopsAtMinus.length > 0) return { ...NO_LEAD, state: 'open', stopsAt: [...new Set([...findStops(circuit, part, plus.points), ...stopsAtMinus])] };

  const homeFrom = new Map(minus.points.map(({ net, way }) => [net, way]));
  const hasCommonGnd = homeFrom.has(GND);
  /** All that hangs together with the GND of the board. While the minus wire is missing, a module is right to be there. */
  const atGround = hasCommonGnd ? [] : followWire(circuit, '-', GND, groundLinks).points.map(({ net }) => net);
  const fed = loads.flatMap((load): LoadLead[] => {
    const at = plus.points.find(({ net }) => net === load.netId);
    const home = load.groundNets.find((net) => homeFrom.has(net));
    // A ground pin without any wire is an open pin, and that is reported for the module.
    const hasWayBack = home !== undefined || load.groundNets.length === 0 || load.groundNets.some((net) => atGround.includes(net));
    return at ? [{ ...leadOver(at.way, home ? homeFrom.get(home) : []), load, hasWayBack }] : [];
  });

  // The nets of the board it gets to by itself and not over another one. Two of them are two ways into the board: no single lead.
  const isOfBoard = (net: string): boolean => findInputAt(board, net) !== undefined || FIXED_RAIL_IDS.includes(net);
  const waysIn = [...plus.reached].filter(([net, way]) => isOfBoard(net) && !way.some(({ from }) => isOfBoard(from)));
  const toBoard = waysIn.length === 1 ? plus.points.find(({ net }) => net === waysIn[0][0]) : undefined;
  const secondWays = waysIn.length > 1 ? waysIn.flatMap(([, way]) => listRefs(way).slice(-1)) : [];
  const input = toBoard && findInputAt(board, toBoard.net);
  const isFeeding = toBoard !== undefined || fed.length > 0;
  return {
    state: !isFeeding ? 'open' : hasCommonGnd && fed.every(({ hasWayBack }) => hasWayBack) ? 'connected' : 'no-gnd',
    ...(toBoard ? leadOver(toBoard.way, homeFrom.get(GND)) : fed[0] ? leadOver(fed[0].plusWay, fed[0].homeWay) : leadOver([])),
    ...(toBoard && hasCommonGnd ? (input ? { input } : { railId: toBoard.net }) : {}),
    loads: fed,
    hasCommonGnd: hasCommonGnd || !isFeeding,
    stopsAt: [...new Set([...secondWays, ...findStops(circuit, part, plus.points)])],
    shortOver: []
  };
}

/** The servos and motors on 5 V or 3.3 V of the circuit, also behind a switch or a fuse. Without a source that leads there, the board feeds them. */
export function listBoardLoads(board: BoardProfile, circuit: CircuitDocument | null | undefined, loads: ReadonlyArray<SupplyLoad>): SupplyLoad[] {
  if (!circuit || circuit.boardId !== board.id || loads.length === 0) return [];
  const ofSources = circuit.parts.filter(isSourcePart).flatMap((source) => traceSupplyLead(board, circuit, source, loads).loads.map(({ load }) => load));
  const atRails = new Set(FIXED_RAIL_IDS.flatMap((rail) => followWire(circuit, '+', rail).points.map(({ net }) => net)));
  return loads.filter((load) => atRails.has(load.netId) && !ofSources.includes(load));
}
