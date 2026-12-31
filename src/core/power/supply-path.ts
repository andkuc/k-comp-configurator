// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type { BoardPowerInput, BoardProfile, CircuitDocument, CircuitPartInstance, ConnectorLoad, SupplyLeadState, SupplyLoad, SupplyStage } from '../../types';
import { FIXED_RAIL_IDS, resolveBoardNet } from '../board-nets';
import { canSwitchOff, findLoadCircuit, loadMaOf, type LoadCircuit } from './connector-loads';
import { findSourceConnector, LOAD_CONNECTORS } from './connectors';
import { listPinLoads, pinsOfLoad, type PinLoad } from './pin-loads';
import { isSourcePart } from './source';
import { LEAD_STEPS, TWO_WAY } from './steps';
import { findWay, stepsFrom, type Way } from './ways';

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

/** All nets the minus wire reaches, through switches and fuses and through the modules whose ground pins are one point. */
function groundReach(circuit: CircuitDocument, minus: string | undefined, loads: ReadonlyArray<SupplyLoad>): Map<string, SupplyStage[]> {
  const reached = new Map<string, SupplyStage[]>();
  const queue: Array<{ net: string; stages: SupplyStage[] }> = minus ? [{ net: minus, stages: [] }] : [];
  for (let here = queue.shift(); here; here = queue.shift()) {
    const { net, stages } = here;
    if (reached.has(net)) continue;
    reached.set(net, stages);
    for (const load of loads) if (load.groundNets.includes(net)) queue.push(...load.groundNets.map((to) => ({ net: to, stages })));
    for (const { to, stage } of stepsFrom(circuit, TWO_WAY, net)) queue.push({ net: to, stages: [...stages, stage] });
  }
  return reached;
}

const NO_LEAD = { stages: [], loads: [], connectors: [], hasCommonGnd: true, plusWay: [] } as const;

const toPlusWay = (way: Way<SupplyStage, unknown>): SupplyLead['plusWay'] => way.stages.map((stage, i) => ({ stage, net: way.nets[i] }));

/** What stands between a source and the loads at connectors: the nets its current comes from and goes back to, with the parts up to there. */
interface Terminals {
  readonly feeds: ReadonlyMap<string, ReadonlyArray<SupplyStage>>;
  readonly homes: ReadonlyMap<string, ReadonlyArray<SupplyStage>>;
  /** The loads that have no way home but over a signal pin of the board, which leads to GND. */
  readonly pinLoads: ReadonlyArray<PinLoad>;
}

/** The circuit of a load, unless it hangs on a rail of the board: then its current is that of the board. */
function circuitFrom({ feeds, homes, pinLoads }: Terminals, circuit: CircuitDocument, connector: CircuitPartInstance): LoadCircuit | null {
  const found = findLoadCircuit(circuit, connector, [...feeds.keys()], [GND, ...homes.keys(), ...pinsOfLoad(pinLoads, connector)]);
  return found && !found.plus.nets.some((net) => FIXED_RAIL_IDS.includes(net)) ? found : null;
}

function listConnectorLeads(circuit: CircuitDocument, ends: Terminals): ConnectorLead[] {
  return circuit.parts.flatMap((part): ConnectorLead[] => {
    const currentMa = loadMaOf(part);
    const found = currentMa > 0 ? circuitFrom(ends, circuit, part) : null;
    if (!found) return [];
    const { plus, minus } = found;
    const before = ends.feeds.get(plus.nets[0]) ?? [];
    const end = minus.nets[minus.nets.length - 1];
    const pin = ends.pinLoads.find(({ net, parts }) => net.id === end && parts.includes(part));
    const behind = ends.homes.get(pin ? GND : end);
    // A pin that leads home is a switch to GND, inside the chip.
    const throughPin: SupplyStage[] = pin ? [{ kind: 'load-switch', ref: pin.net.label }] : [];
    const stages = [...before, ...plus.stages, ...minus.stages, ...throughPin, ...(behind ?? [])].filter((s) => s !== null);
    return [{
      load: { partId: part.id, ref: part.refDes, currentMa, isSwitched: canSwitchOff(stages) },
      stages,
      plusWay: plus.stages.flatMap((stage, i) => (stage && stage.kind !== 'load-switch' ? [{ stage, net: plus.nets[i + 1] }] : [])),
      hasWayBack: behind !== undefined
    }];
  });
}

/** A connector the source leads to, but not the one it is plugged in at. */
function findSilentConnector(circuit: CircuitDocument, source: CircuitPartInstance, ends: Terminals): string | undefined {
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
      || listConnectorLeads(circuit, { feeds: new Map([[minus, []]]), homes: new Map(), pinLoads: [] }).length > 0;
  };
  if (isReversed()) return { ...NO_LEAD, state: 'reversed' };
  const reach = groundReach(circuit, minus, loads);
  const back = reach.get(GND);
  const atGnd = groundReach(circuit, GND, loads);
  const fed = loads.flatMap((load): LoadLead[] => {
    const way = findWay(circuit, plus, LEAD_STEPS, (net) => (net === load.netId ? true : undefined));
    if (!way) return [];
    const home = load.groundNets.map((net) => reach.get(net)).find((stages) => stages !== undefined);
    // A ground pin without any wire is an open pin, and that is reported for the module.
    const hasWayBack = load.groundNets.length === 0 || load.groundNets.some((net) => reach.has(net) || atGnd.has(net));
    return [{ load, stages: [...way.stages, ...(home ?? [])], plusWay: toPlusWay(way), hasWayBack }];
  });
  const way = findWay(circuit, plus, LEAD_STEPS, inputAt);
  const ends: Terminals = {
    feeds: new Map([...(way ? netsBehindInput(board, way.end).map((net) => [net, way.stages] as const) : []), ...(plus ? [[plus, []] as const] : [])]),
    homes: reach,
    pinLoads: listPinLoads(board, circuit)
  };
  const connectors = listConnectorLeads(circuit, ends);
  // Board and modules need the ground of the board. A motor on a relay has a circuit of its own, and that only has to be closed.
  const hasCommonGnd = (back !== undefined || !(way || fed.length > 0)) && connectors.every((c) => c.hasWayBack);
  const lead = { stages: [], loads: fed, connectors, hasCommonGnd, state: hasCommonGnd && fed.every((l) => l.hasWayBack) ? 'connected' : 'no-gnd' } as const;

  if (way) return { ...lead, plusWay: toPlusWay(way), ...(back ? { input: way.end, stages: [...way.stages, ...back] } : {}) };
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
