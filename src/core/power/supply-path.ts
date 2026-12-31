// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type {
  BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, ConnectorLoad, SupplyLeadState, SupplyLoad, SupplyShort, SupplyStage
} from '../../types';
import { findInputAt, FIXED_RAIL_IDS, isSupplyNetId, resolveBoardNet } from '../board-nets';
import { canSwitchOff, listLoadCircuits, loadAtConnector, loadMaOf, loadOfModule, pinTerminal, type Load, type LoadCircuit, type Terminal } from './connector-loads';
import { findSourceConnector, LOAD_CONNECTORS } from './connectors';
import { pickPeak, type Draw } from './load-peak';
import { groundReach, homesOf } from './load-supplies';
import { homesAtPins, isSignalNet, listPinLoads, runsFedByPins, type LoadRuns, type PinLoad } from './pin-loads';
import { isSourcePart } from './source';
import { findShort } from './source-short';
import { LEAD_STEPS } from './steps';
import { areOpenTogether, findWay, listWays, type Positions, type Way } from './ways';

const GND = 'NET_GND';

/** The positions of the switches in which a load draws its current from the source. Without them it always does. */
type Runs = Pick<Draw, 'runs'>;

/** A module pin the source feeds, with the parts in the plus wire up to it and those in the minus wire. */
export interface LoadLead extends Runs {
  readonly load: SupplyLoad;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly plusWay: SupplyLead['plusWay'];
  /** False when its ground pin hangs on a net that leads neither to the minus of the source nor to GND. */
  readonly hasWayBack: boolean;
}

/** A load at a connector the source feeds. `plusWay` holds the parts of the lead only, not what switches the load. */
export interface ConnectorLead extends Runs {
  readonly load: ConnectorLoad;
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly plusWay: SupplyLead['plusWay'];
  /** False when its current reaches the GND of the board, but not the minus of the source. */
  readonly hasWayBack: boolean;
}

export interface SupplyLead {
  readonly state: SupplyLeadState;
  readonly short?: SupplyShort;
  readonly input?: BoardPowerInput;
  /** Of the board at this input. */
  readonly runs?: Draw['runs'];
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

const NO_LEAD = { stages: [], loads: [], connectors: [], hasCommonGnd: true, plusWay: [] } as const;

const toPlusWay = (way: Way<SupplyStage, unknown>): SupplyLead['plusWay'] => way.stages.map((stage, i) => ({ stage, net: way.nets[i] }));

/** What stands between a source and the loads at connectors. */
interface SourceEnds {
  readonly feeds: ReadonlyArray<Terminal | string>;
  readonly homes: ReadonlyArray<Terminal>;
  /** The loads that have no way home but over a signal pin of the board, which leads to GND. */
  readonly pinLoads: ReadonlyArray<PinLoad>;
}

/** The pins that lead the current of a load home, with all that lies between GND and the source. */
const homesOverPins = ({ homes, pinLoads }: SourceEnds, connector: CircuitPartInstance): Terminal[] =>
  homesAtPins(pinLoads, connector).flatMap((pin) => homes.filter(({ net }) => net === GND).map((gnd) =>
    ({ ...gnd, net: pin.net, stages: [...pin.stages, ...gnd.stages], positions: new Map([...gnd.positions, ...pin.positions]) })));

/** The circuits of a load, the surest first, unless it hangs on a rail of the board: then its current is that of the board. */
function circuitsFrom(ends: SourceEnds, circuit: CircuitDocument, connector: CircuitPartInstance): LoadCircuit[] {
  const found = listLoadCircuits(circuit, loadAtConnector(connector), ends.feeds, [...ends.homes, ...homesOverPins(ends, connector)]);
  return found[0]?.plus.nets.some((net) => FIXED_RAIL_IDS.includes(net)) ? [] : found;
}

/** For the board or a module. When its circuit is not closed, the wire home is missing: that is reported, and its current counts. */
function runsOf(ends: SourceEnds, circuit: CircuitDocument, load: Load): Runs {
  const found = listLoadCircuits(circuit, load, ends.feeds, ends.homes);
  return found.length > 0 ? { runs: found.map(({ positions }) => positions) } : {};
}

function listConnectorLeads(circuit: CircuitDocument, ends: SourceEnds): ConnectorLead[] {
  return circuit.parts.flatMap((part): ConnectorLead[] => {
    const currentMa = loadMaOf(part);
    const circuits = currentMa > 0 ? circuitsFrom(ends, circuit, part) : [];
    if (circuits.length === 0) return [];
    const [{ plus, minus }] = circuits;
    const stages = [...plus.from.stages, ...plus.stages, ...minus.stages, ...minus.to.stages].filter((s) => s !== null);
    return [{
      load: { partId: part.id, ref: part.refDes, currentMa, isSwitched: canSwitchOff(stages) },
      stages,
      plusWay: plus.stages.flatMap((stage, i) => (stage && stage.kind !== 'load-switch' ? [{ stage, net: plus.nets[i + 1] }] : [])),
      hasWayBack: !minus.to.isStray,
      runs: circuits.map(({ positions }) => positions)
    }];
  });
}

/** A connector the source leads to, but not the one it is plugged in at. */
function findSilentConnector(circuit: CircuitDocument, source: CircuitPartInstance, ends: SourceEnds): string | undefined {
  const own = findSourceConnector(circuit, source);
  return circuit.parts.find((p) => p !== own && LOAD_CONNECTORS.includes(p.partDefId) && loadMaOf(p) === 0 && circuitsFrom(ends, circuit, p).length > 0)?.refDes;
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
  const inputAt = (netId: string): BoardPowerInput | undefined => findInputAt(board, netId);
  const isGround = (netId: string): boolean => netId === GND || loads.some((l) => l.groundNets.includes(netId));
  const loadAt = (netId: string): SupplyLoad | undefined => loads.find((l) => l.netId === netId);
  const plus = part.pinNets['+'];
  const minus = part.pinNets['-'];

  /** Plus is where minus belongs, and minus is at a supply net of the board, or where the source would feed something with its wires changed over. */
  const isReversed = (): boolean => {
    const homes = groundReach(circuit, plus, loads).filter(({ net }) => isGround(net));
    if (!minus || homes.length === 0) return false;
    return listWays(circuit, minus, LEAD_STEPS).some(({ end, positions }) => (isSupplyNetId(end) || loadAt(end)) && homes.some((home) => areOpenTogether(positions, home.positions)))
      || listConnectorLeads(circuit, { feeds: [minus], homes, pinLoads: [] }).length > 0;
  };
  const reach = groundReach(circuit, minus, loads);
  const back = reach.find(({ net }) => net === GND);
  const atGnd = groundReach(circuit, GND, loads);
  const way = findWay(circuit, plus, LEAD_STEPS, inputAt);
  const ends: SourceEnds = {
    feeds: plus ? [...(way ? netsBehindInput(board, way.end).map((net) => ({ ...way, net, nets: [plus, ...way.nets] })) : []), plus] : [],
    homes: homesOf(reach),
    pinLoads: listPinLoads(board, circuit)
  };
  const short = findShort(circuit, ends.feeds, reach);
  const noLead = { ...NO_LEAD, ...(short ? { short } : {}) };
  if (isReversed()) return { ...noLead, state: 'reversed' };
  const fed = loads.flatMap((load): LoadLead[] => {
    const wayTo = findWay(circuit, plus, LEAD_STEPS, (net) => (net === load.netId ? true : undefined));
    if (!wayTo) return [];
    const home = load.groundNets.map((net) => reach.find((r) => r.net === net)).find((r) => r !== undefined);
    // A ground pin without any wire is an open pin, and that is reported for the module.
    const hasWayBack = load.groundNets.length === 0 || home !== undefined || atGnd.some(({ net }) => load.groundNets.includes(net));
    return [{ load, stages: [...wayTo.stages, ...(home?.stages ?? [])], plusWay: toPlusWay(wayTo), hasWayBack, ...runsOf(ends, circuit, loadOfModule(load)) }];
  });
  const connectors = listConnectorLeads(circuit, ends);
  // Board and modules need the ground of the board. A motor on a relay has a circuit of its own, and that only has to be closed.
  const hasCommonGnd = (back !== undefined || !(way || fed.length > 0)) && connectors.every((c) => c.hasWayBack);
  const lead = { ...noLead, loads: fed, connectors, hasCommonGnd, state: hasCommonGnd && fed.every((l) => l.hasWayBack) ? 'connected' : 'no-gnd' } as const;

  if (way) {
    const toBoard = { ...lead, plusWay: toPlusWay(way) };
    if (!back) return toBoard;
    const asLoad: Load = { ma: 0, plusNets: [resolveBoardNet(board, way.end.plusPin).id], minusNets: [GND] };
    return { ...toBoard, input: way.end, stages: [...way.stages, ...back.stages], ...runsOf(ends, circuit, asLoad) };
  }
  const [first] = [...fed, ...connectors];
  if (first) return { ...lead, plusWay: first.plusWay };
  const waitsFor = findSilentConnector(circuit, part, ends);
  return { ...noLead, state: 'open', ...(waitsFor ? { waitsFor } : {}) };
}

/**
 * The connectors whose load hangs on 5 V, 3.3 V or a signal pin of the board, so that its current is that of the board: those that
 * draw the most at the same time. A load a source can feed as well, through a relay for instance, belongs to the source: it never counts twice.
 */
export function listBoardLoads(board: BoardProfile, circuit: CircuitDocument | null | undefined, loads: ReadonlyArray<SupplyLoad>): CircuitPartInstance[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const ofSources = circuit.parts.filter(isSourcePart).flatMap((source) => traceSupplyLead(board, circuit, source, loads).connectors);
  const pinLoads = listPinLoads(board, circuit);
  const pinsAt = (level: 0 | 1): Terminal[] => circuit.nets.filter(isSignalNet).map((net) => pinTerminal(net, level));
  const onBoard = circuit.parts.filter((part) => loadMaOf(part) > 0 && !ofSources.some(({ load }) => load.partId === part.id)).map((part): LoadRuns => {
    const load = loadAtConnector(part);
    const runsFrom = (feeds: ReadonlyArray<string | Terminal>): Positions[] =>
      listLoadCircuits(circuit, load, feeds, [GND, ...pinsAt(0)]).map(({ positions }) => positions);
    const atRails = runsFrom(FIXED_RAIL_IDS);
    // What only a pin joins to the board, like the data line of an LED strip with a supply of its own, is no load of the board.
    return { part, ma: load.ma, runs: atRails.length > 0 ? [...atRails, ...runsFrom(pinsAt(1))] : runsFedByPins(pinLoads, part) };
  });
  return pickPeak(onBoard).map(({ part }) => part);
}
