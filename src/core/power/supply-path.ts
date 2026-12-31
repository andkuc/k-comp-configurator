// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, ConnectorLoad, SupplyLeadState, SupplyLoad, SupplyStage } from '../../types';
import { FIXED_RAIL_IDS, resolveBoardNet } from '../board-nets';
import { canSwitchOff, findLoadCircuit, loadMaOf, type LoadCircuit, type Terminal } from './connector-loads';
import { findSourceConnector, LOAD_CONNECTORS } from './connectors';
import { listPinLoads, pinsOfLoad, type PinLoad } from './pin-loads';
import { isSourcePart } from './source';
import { LEAD_STEPS, TWO_WAY } from './steps';
import { findWay, stepsFrom, walk, type Way } from './ways';

const GND = 'NET_GND';

/** A module pin the source feeds, with the parts in the plus wire up to it and those in the minus wire. */
export interface LoadLead {
  readonly load: SupplyLoad;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly plusWay: SupplyLead['plusWay'];
  /** False when its ground pin hangs on a net that leads neither to the minus of the source nor to GND. */
  readonly hasWayBack: boolean;
}

/** A load at a connector the source feeds. `plusWay` holds the parts of the lead only, not what switches the load. */
export interface ConnectorLead {
  readonly load: ConnectorLoad;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly plusWay: SupplyLead['plusWay'];
  /** False when its current reaches the GND of the board, but not the minus of the source. */
  readonly hasWayBack: boolean;
}

export interface SupplyLead {
  readonly state: SupplyLeadState;
  readonly input?: BoardPowerInput;
  readonly stages: ReadonlyArray<SupplyStage>;
  /** Servos and motors the plus wire leads to. */
  readonly loads: ReadonlyArray<LoadLead>;
  readonly connectors: ReadonlyArray<ConnectorLead>;
  /** The connector it leads to although nobody has said how much hangs there. Only when it feeds nothing else. */
  readonly waitsFor?: string;
  /** False when the minus wire is missing: board and modules have no ground in common with the source, or the current of a connector does not get home. */
  readonly hasCommonGnd: boolean;
  /** The parts in the plus wire in the order the current passes them, each with the net behind it. */
  readonly plusWay: ReadonlyArray<{ readonly stage: SupplyStage; readonly net: string }>;
}

/** The ways of the minus wire to every net it reaches: through switches and fuses, and through the modules whose ground pins are one point. */
function groundReach(circuit: CircuitDocument, minus: string | undefined, loads: ReadonlyArray<SupplyLoad>): Terminal[] {
  const throughModules = (net: string): Array<{ to: string; stage: null }> =>
    loads.filter((load) => load.groundNets.includes(net)).flatMap((load) => load.groundNets.map((to) => ({ to, stage: null })));
  const ways = walk<SupplyStage | null>(minus, (net) => [...throughModules(net), ...stepsFrom(circuit, TWO_WAY, net)]);
  return ways.map(({ end, stages, positions }) => ({ net: end, stages: stages.filter((stage) => stage !== null), positions }));
}

const NO_LEAD = { stages: [], loads: [], connectors: [], hasCommonGnd: true, plusWay: [] } as const;

const toPlusWay = (way: Way<SupplyStage, unknown>): SupplyLead['plusWay'] => way.stages.map((stage, i) => ({ stage, net: way.nets[i] }));

/** What stands between a source and the loads at connectors. */
interface SourceEnds {
  readonly feeds: ReadonlyArray<Terminal | string>;
  readonly homes: ReadonlyArray<Terminal>;
  /** The loads that have no way home but over a signal pin of the board, which leads to GND. */
  readonly pinLoads: ReadonlyArray<PinLoad>;
}

/** Where the current of a source goes home. The GND of the board always counts: when the source does not reach it, the common ground is missing. */
function homesOf(reach: ReadonlyArray<Terminal>): Terminal[] {
  return reach.some(({ net }) => net === GND) ? [...reach] : [...reach, { net: GND, stages: [], positions: new Map(), isStray: true }];
}

/** A signal pin that leads home is a switch to GND, inside the chip. */
const homesAtPins = ({ homes, pinLoads }: SourceEnds, connector: CircuitPartInstance): Terminal[] =>
  pinLoads.filter(({ parts }) => parts.includes(connector)).flatMap(({ net }) =>
    homes.filter((home) => home.net === GND).map((gnd) => ({ ...gnd, net: net.id, stages: [{ kind: 'load-switch', ref: net.label } as const, ...gnd.stages] })));

/** The circuit of a load, unless it hangs on a rail of the board: then its current is that of the board. */
function circuitFrom(ends: SourceEnds, circuit: CircuitDocument, connector: CircuitPartInstance): LoadCircuit | null {
  const found = findLoadCircuit(circuit, connector, ends.feeds, [...ends.homes, ...homesAtPins(ends, connector)]);
  return found && !found.plus.nets.some((net) => FIXED_RAIL_IDS.includes(net)) ? found : null;
}

function listConnectorLeads(circuit: CircuitDocument, ends: SourceEnds): ConnectorLead[] {
  return circuit.parts.flatMap((part): ConnectorLead[] => {
    const currentMa = loadMaOf(part);
    const found = currentMa > 0 ? circuitFrom(ends, circuit, part) : null;
    if (!found) return [];
    const { plus, minus } = found;
    const stages = [...plus.from.stages, ...plus.stages, ...minus.stages, ...minus.to.stages].filter((s) => s !== null);
    return [{
      load: { partId: part.id, ref: part.refDes, currentMa, isSwitched: canSwitchOff(stages) },
      stages,
      plusWay: plus.stages.flatMap((stage, i) => (stage && stage.kind !== 'load-switch' ? [{ stage, net: plus.nets[i + 1] }] : [])),
      hasWayBack: !minus.to.isStray
    }];
  });
}

/** A connector the source leads to, but not the one it is plugged in at. */
function findSilentConnector(circuit: CircuitDocument, source: CircuitPartInstance, ends: SourceEnds): string | undefined {
  const own = findSourceConnector(circuit, source);
  return circuit.parts.find((p) => p !== own && LOAD_CONNECTORS.includes(p.partDefId) && loadMaOf(p) === 0 && circuitFrom(ends, circuit, p))?.refDes;
}

/** Inputs that lie behind the first parts of another one: `VIN` of the K-Comp V2 gets the voltage of the jack through D2. */
function netsBehindInput(board: BoardProfile, input: BoardPowerInput): string[] {
  const isBehind = ({ stages }: BoardPowerInput): boolean =>
    stages.length < input.stages.length && stages.every((s, i) => s.ref === input.stages[input.stages.length - stages.length + i].ref);
  return (board.powerInputs ?? []).filter(isBehind).map((i) => resolveBoardNet(board, i.plusPin).id);
}

/** Where the two wires of a source lead. `loads` are the module pins that hang on nets of the circuit; the connectors stand in the circuit itself. */
export function traceSupplyLead(
  board: BoardProfile,
  circuit: CircuitDocument,
  part: CircuitPartInstance,
  loads: ReadonlyArray<SupplyLoad> = []
): SupplyLead {
  const inputAt = (netId: string): BoardPowerInput | undefined =>
    board.powerInputs?.find((i) => resolveBoardNet(board, i.plusPin).id === netId);
  const gndAt = (netId: string): true | undefined => (netId === GND || loads.some((l) => l.groundNets.includes(netId)) ? true : undefined);
  const loadAt = (netId: string): SupplyLoad | undefined => loads.find((l) => l.netId === netId);
  const plus = part.pinNets['+'];
  const minus = part.pinNets['-'];

  const isReversed = (): boolean => {
    if (!minus || !findWay(circuit, plus, TWO_WAY, gndAt)) return false;
    return findWay(circuit, minus, TWO_WAY, (net) => inputAt(net) ?? loadAt(net)) !== null
      || listConnectorLeads(circuit, { feeds: [minus], homes: homesOf([]), pinLoads: [] }).length > 0;
  };
  if (isReversed()) return { ...NO_LEAD, state: 'reversed' };
  const reach = groundReach(circuit, minus, loads);
  const back = reach.find(({ net }) => net === GND);
  const atGnd = groundReach(circuit, GND, loads);
  const fed = loads.flatMap((load): LoadLead[] => {
    const way = findWay(circuit, plus, LEAD_STEPS, (net) => (net === load.netId ? true : undefined));
    if (!way) return [];
    const home = load.groundNets.map((net) => reach.find((r) => r.net === net)).find((r) => r !== undefined);
    // A ground pin without any wire is an open pin, and that is reported for the module.
    const hasWayBack = load.groundNets.length === 0 || home !== undefined || atGnd.some(({ net }) => load.groundNets.includes(net));
    return [{ load, stages: [...way.stages, ...(home?.stages ?? [])], plusWay: toPlusWay(way), hasWayBack }];
  });
  const way = findWay(circuit, plus, LEAD_STEPS, inputAt);
  const ends: SourceEnds = {
    feeds: [...(way ? netsBehindInput(board, way.end).map((net) => ({ net, stages: way.stages, positions: way.positions })) : []), ...(plus ? [plus] : [])],
    homes: homesOf(reach),
    pinLoads: listPinLoads(board, circuit)
  };
  const connectors = listConnectorLeads(circuit, ends);
  // Board and modules need the ground of the board. A motor on a relay has a circuit of its own, and that only has to be closed.
  const hasCommonGnd = (back !== undefined || !(way || fed.length > 0)) && connectors.every((c) => c.hasWayBack);
  const lead = { stages: [], loads: fed, connectors, hasCommonGnd, state: hasCommonGnd && fed.every((l) => l.hasWayBack) ? 'connected' : 'no-gnd' } as const;

  if (way) return { ...lead, plusWay: toPlusWay(way), ...(back ? { input: way.end, stages: [...way.stages, ...back.stages] } : {}) };
  const [first] = [...fed, ...connectors];
  if (first) return { ...lead, plusWay: first.plusWay };
  const waitsFor = findSilentConnector(circuit, part, ends);
  return { ...NO_LEAD, state: 'open', ...(waitsFor ? { waitsFor } : {}) };
}

/**
 * The connectors whose load hangs on 5 V, 3.3 V or a signal pin of the board, so that its current is that of the board. A load
 * a source can feed as well, through a relay for instance, belongs to the source: it never counts twice.
 */
export function listBoardLoads(board: BoardProfile, circuit: CircuitDocument | null | undefined, loads: ReadonlyArray<SupplyLoad>): CircuitPartInstance[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const ofSources = circuit.parts.filter(isSourcePart).flatMap((source) => traceSupplyLead(board, circuit, source, loads).connectors);
  const pinLoads = listPinLoads(board, circuit);
  const isOnBoard = (part: CircuitPartInstance): boolean => pinLoads.some(({ fed }) => fed.includes(part))
    || findLoadCircuit(circuit, part, FIXED_RAIL_IDS, [GND, ...pinsOfLoad(pinLoads, part)]) !== null;
  return circuit.parts.filter((part) => loadMaOf(part) > 0 && !ofSources.some(({ load }) => load.partId === part.id) && isOnBoard(part));
}
