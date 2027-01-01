// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Follows the wires from a source through fuses, switches, diodes and regulators to the board and to the modules it feeds (100% DOM-Free)
import type {
  BoardPowerInput, BoardProfile, ChargingWay, CircuitDocument, CircuitPartInstance, ConnectorLoad, SupplyLeadState, SupplyLoad, SupplyShort, SupplyStage
} from '../../types';
import { findInputAt, FIXED_RAIL_IDS, isSupplyNetId } from '../board-nets';
import {
  bySurest, canSwitchOff, listClosed, listLoadCircuits, listWaysHome, listWaysTo, loadAtConnector, loadMaOf, loadOfModule, pickSurest, pinTerminal,
  type Load, type LoadCircuit, type NetWay, type Terminal, type Terminals
} from './connector-loads';
import { findSourceConnector, LOAD_CONNECTORS } from './connectors';
import { pickPeak, type Draw } from './load-peak';
import { feedsOf, groundReach, listHomesOf, listSourceCircuits, loadOfBoard, loadOfRails } from './load-supplies';
import { homesAtPins, isSignalNet, listPinLoads, runsFedByPins, type LoadRuns, type PinLoad } from './pin-loads';
import { isSourcePart } from './source';
import { findShort } from './source-short';
import { loadSteps } from './steps';
import { areOpenTogether, listWays, type Positions } from './ways';

const GND = 'NET_GND';

/** How a source feeds one of its loads. */
interface Lead {
  /** The parts in the plus wire up to the load, those of the board it passes included, then those on the way home. */
  readonly stages: ReadonlyArray<SupplyStage>;
  /** Those of `stages` that are on the board: D2, when a battery at the jack feeds a load at `VIN`. */
  readonly onBoard?: ReadonlyArray<SupplyStage>;
  /** The parts in the plus wire in the order the current passes them, each with the net behind it. */
  readonly plusWay: ReadonlyArray<{ readonly stage: SupplyStage; readonly net: string }>;
  /** The positions of the switches in which the load draws its current from the source. Without them it always does. */
  readonly runs?: Draw['runs'];
}

/** The way on which the board charges the source, as seen from its plus. */
type ChargingLead = ChargingWay & Pick<Lead, 'plusWay'>;

/** A module pin the source feeds. */
export interface LoadLead extends Lead {
  readonly load: SupplyLoad;
  /** False when its ground pin hangs on a net that leads neither to the minus of the source nor to GND. */
  readonly hasWayBack: boolean;
}

/** A load at a connector the source feeds. */
export interface ConnectorLead extends Lead {
  readonly load: ConnectorLoad;
  /** False when its current reaches the GND of the board, but not the minus of the source. */
  readonly hasWayBack: boolean;
}

/** A rail the source feeds although it is no input of the board. */
export interface RailLead {
  readonly netId: string;
  /** The parts in the plus wire, then those on the way home. */
  readonly stages: ReadonlyArray<SupplyStage>;
  /** Present when the board charges the source from there, in at least one position of the switches. */
  readonly charging?: ChargingLead;
}

/** Of the board at `input`, when the source feeds it. */
export interface SupplyLead extends Lead {
  readonly state: SupplyLeadState;
  readonly short?: SupplyShort;
  readonly input?: BoardPowerInput;
  /** Present when the board charges the source from an input, in at least one position of the switches. */
  readonly charging?: ChargingLead;
  /** Servos and motors the source feeds. */
  readonly loads: ReadonlyArray<LoadLead>;
  readonly connectors: ReadonlyArray<ConnectorLead>;
  /** The rail it feeds that is no input of the board. */
  readonly rail?: RailLead;
  /** The connector it leads to although nobody has said how much hangs there. Only when it feeds nothing else. */
  readonly waitsFor?: string;
  /** False when the minus wire is missing: board and modules have no ground in common with the source, or the current of a connector does not get home. */
  readonly hasCommonGnd: boolean;
  /** The parts that change the voltage in a way nobody calculates, when the board, a rail of it or a module hangs behind them. */
  readonly unknownBehind: ReadonlyArray<string>;
}

const NO_LEAD = { stages: [], loads: [], connectors: [], hasCommonGnd: true, plusWay: [], unknownBehind: [] } as const;

const leadOver = ({ from: { stages, onBoard = [] }, ...plus }: NetWay, minus?: NetWay): Lead => ({
  stages: [...stages, ...onBoard, ...plus.stages, ...(minus ? [...minus.stages, ...minus.to.stages] : [])],
  onBoard,
  plusWay: plus.stages.map((stage, i) => ({ stage, net: plus.nets[i + 1] }))
});

/** The parts of the lead by name, each once. A transistor or a relay switches the load and is none of them, and what is on the board nobody has to fit. */
export function leadRefsOf({ rail, ...lead }: SupplyLead): string[] {
  const all: ReadonlyArray<Pick<Lead, 'stages' | 'onBoard'>> = [lead, ...lead.loads, ...lead.connectors, ...(rail ? [rail] : [])];
  const inLead = all.flatMap(({ stages, onBoard = [] }) => stages.filter((stage) => !onBoard.includes(stage) && stage.kind !== 'load-switch' && stage.kind !== 'other'));
  return [...new Set(inLead.map(({ ref }) => ref))];
}

/** What stands between a source and its loads. */
interface SourceEnds {
  readonly feeds: Terminals;
  readonly homes: ReadonlyArray<Terminal>;
}

interface FoundLead extends Lead {
  /** The net of the load it arrives at. */
  readonly end: string;
  readonly hasWayBack: boolean;
}

/** The surest way from a source to a load. While no circuit is closed, the wire home is missing or the source is shorted: that is reported, and the current counts all the same. */
function findLead(circuit: CircuitDocument, load: Load, { feeds, homes }: SourceEnds): FoundLead | null {
  const circuits = listLoadCircuits(circuit, load, feeds, homes);
  const plus = circuits[0]?.plus ?? pickSurest(listWaysTo(circuit, load, feeds));
  const minus = circuits[0]?.minus ?? pickSurest(listWaysHome(circuit, load, homes));
  const runs = circuits.length > 0 ? { runs: circuits.map(({ positions }) => positions) } : {};
  return plus ? { ...leadOver(plus, minus), ...runs, end: plus.to.net, hasWayBack: minus !== undefined } : null;
}

/** The parts behind which nobody knows the voltage. */
const listUnknown = ({ stages }: Pick<Lead, 'stages'>): string[] => stages.filter(({ kind }) => kind === 'other').map(({ ref }) => ref);
const isKnown = (lead: Pick<Lead, 'stages'>): boolean => listUnknown(lead).length === 0;

const isDiode = ({ partDefId }: CircuitPartInstance): boolean => partDefId === 'diode';

/** What leads to a rail from another supply net of the board belongs to that net. */
const isDirect = ({ plus }: { readonly plus: NetWay }): boolean => !plus.nets.slice(0, -1).some(isSupplyNetId);

/**
 * The surest way on which the board charges a source. That current flows the other way round, out of the board and into the plus, so
 * the search turns every diode round: what the source reaches then, reaches the source. All other parts let a current back. An input
 * with a diode of its own, like the jack of the K-Comp V2, holds it back.
 */
function findCharging(board: BoardProfile, circuit: CircuitDocument, load: Load, { feeds, homes }: SourceEnds): ChargingLead | undefined {
  const parts = circuit.parts.map((part) => (isDiode(part) ? { ...part, pinNets: { A: part.pinNets.K, K: part.pinNets.A } } : part));
  const inputOf = ({ plus }: LoadCircuit): BoardPowerInput | undefined => findInputAt(board, plus.to.net);
  const [back] = listClosed({ ...circuit, parts }, load, feeds, homes).sort(bySurest).filter((way) => {
    const input = inputOf(way);
    return input ? !input.stages?.some(({ kind }) => kind === 'diode') : isDirect(way);
  });
  if (!back) return undefined;
  const { stages, plusWay } = leadOver(back.plus, back.minus);
  const input = inputOf(back);
  return { over: [...new Set(stages.map(({ ref }) => ref))], plusWay, ...(input ? { input } : {}) };
}

/**
 * How a source leads to a rail that is no input of the board. A way without a diode comes first: it brings the most there. Without
 * `homes` the minus wire is missing, and only the plus wire counts.
 */
function findRailLead(board: BoardProfile, circuit: CircuitDocument, ends: SourceEnds): RailLead | null {
  const load = loadOfRails(board);
  const find = (wired: CircuitDocument): RailLead[] => {
    const ways: ReadonlyArray<{ readonly plus: NetWay; readonly minus?: NetWay }> =
      ends.homes.length > 0 ? listClosed(wired, load, ends.feeds, ends.homes) : listWaysTo(wired, load, ends.feeds).map((plus) => ({ plus }));
    return ways.filter(isDirect).map(({ plus, minus }) => ({ netId: plus.to.net, stages: leadOver(plus, minus).stages }));
  };
  const leads = [...find({ ...circuit, parts: circuit.parts.filter((part) => !isDiode(part)) }), ...find(circuit)];
  const lead = leads.find(isKnown) ?? leads[0];
  const charging = findCharging(board, circuit, load, ends);
  return lead ? { ...lead, ...(charging ? { charging } : {}) } : null;
}

/** The pins that lead the current of a load home, with all that lies between GND and the source. */
const homesOverPins = (homes: ReadonlyArray<Terminal>, pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): Terminal[] =>
  homesAtPins(pinLoads, connector).flatMap((pin) => homes.filter(({ net }) => net === GND).map((gnd) =>
    ({ ...gnd, net: pin.net, stages: [...pin.stages, ...gnd.stages], positions: new Map([...gnd.positions, ...pin.positions]) })));

/** The circuits of a load at a connector from the source, also those that lead home over a signal pin: when it has no other way, `pinLoads` has it. */
const circuitsFrom = (circuit: CircuitDocument, { feeds, homes }: SourceEnds, pinLoads: ReadonlyArray<PinLoad>, connector: CircuitPartInstance): LoadCircuit[] =>
  listSourceCircuits(circuit, connector, feeds, [...homes, ...homesOverPins(homes, pinLoads, connector)]);

function listConnectorLeads(circuit: CircuitDocument, ends: SourceEnds, pinLoads: ReadonlyArray<PinLoad>): ConnectorLead[] {
  return circuit.parts.flatMap((part): ConnectorLead[] => {
    const currentMa = loadMaOf(part);
    const circuits = currentMa > 0 ? circuitsFrom(circuit, ends, pinLoads, part) : [];
    if (circuits.length === 0) return [];
    const [{ plus, minus }] = circuits;
    const lead = leadOver(plus, minus);
    return [{
      ...lead,
      load: { partId: part.id, ref: part.refDes, currentMa, isSwitched: canSwitchOff(lead.stages) },
      hasWayBack: !minus.to.isStray,
      runs: circuits.map(({ positions }) => positions)
    }];
  });
}

/** A connector the source leads to, but not the one it is plugged in at. */
function findSilentConnector(circuit: CircuitDocument, source: CircuitPartInstance, ends: SourceEnds, pinLoads: ReadonlyArray<PinLoad>): string | undefined {
  const own = findSourceConnector(circuit, source);
  return circuit.parts.find((p) => p !== own && LOAD_CONNECTORS.includes(p.partDefId) && loadMaOf(p) === 0 && circuitsFrom(circuit, ends, pinLoads, p).length > 0)?.refDes;
}

/** Plus is where minus belongs, and minus is at a supply net of the board, or where the source would feed something with its wires changed over. */
function isReversed(circuit: CircuitDocument, { pinNets: { '+': plus, '-': minus } }: CircuitPartInstance, loads: ReadonlyArray<SupplyLoad>): boolean {
  const homes = groundReach(circuit, plus, loads).filter(({ net }) => net === GND || loads.some((l) => l.groundNets.includes(net)));
  if (!minus || homes.length === 0) return false;
  const isFed = (net: string): boolean => isSupplyNetId(net) || loads.some((l) => l.netId === net);
  return listWays(circuit, minus, loadSteps(0)).some(({ end, positions }) => isFed(end) && homes.some((home) => areOpenTogether(positions, home.positions)))
    || listConnectorLeads(circuit, { feeds: [minus], homes }, []).length > 0;
}

/** Where the two wires of a source lead. `loads` are the module pins that hang on nets of the circuit; the connectors stand in the circuit itself. */
export function traceSupplyLead(
  board: BoardProfile,
  circuit: CircuitDocument,
  part: CircuitPartInstance,
  loads: ReadonlyArray<SupplyLoad> = []
): SupplyLead {
  const plus = part.pinNets['+'];
  const ends: SourceEnds = { feeds: feedsOf(board, circuit, part), homes: listHomesOf(circuit, part, loads) };
  const reached = ends.homes.filter(({ isStray }) => !isStray);
  const connected = circuit.parts.filter((p) => loadMaOf(p) > 0).map(loadAtConnector);
  const short = findShort(circuit, ends.feeds, reached, [loadOfBoard(board), ...loads.map(loadOfModule), ...connected]);
  const noLead = { ...NO_LEAD, ...(short ? { short } : {}) };
  if (isReversed(circuit, part, loads)) return { ...noLead, state: 'reversed' };

  const atPlus: SourceEnds = { feeds: plus ? [plus] : [], homes: ends.homes };
  const way = findLead(circuit, loadOfBoard(board), atPlus);
  const modules = loads.flatMap((load): LoadLead[] => {
    const lead = findLead(circuit, loadOfModule(load), ends);
    // A ground pin without any wire is an open pin, and that is reported for the module.
    return lead ? [{ ...lead, load, hasWayBack: lead.hasWayBack || load.groundNets.length === 0 }] : [];
  });
  // Board and modules need the ground of the board. A motor on a relay has a circuit of its own, and that only has to be closed.
  const isGrounded = listWaysHome(circuit, loadOfBoard(board), reached).length > 0;
  const toRail = findRailLead(board, circuit, { feeds: atPlus.feeds, homes: isGrounded ? reached : [] });
  const unknownBehind = [...new Set([way, toRail, ...modules].flatMap((lead) => (lead ? listUnknown(lead) : [])))];
  const rail = toRail && isKnown(toRail) ? toRail : null;
  const toBoard = way && isKnown(way) ? way : null;
  const fed = modules.filter(isKnown);
  const pinLoads = listPinLoads(board, circuit);
  const connectors = listConnectorLeads(circuit, ends, pinLoads);
  const hasCommonGnd = (isGrounded || !(toBoard || fed.length > 0)) && connectors.every((c) => c.hasWayBack);
  const common = { ...noLead, unknownBehind, ...(rail && isGrounded ? { rail } : {}) };
  const lead = { ...common, loads: fed, connectors, hasCommonGnd, state: hasCommonGnd && fed.every((l) => l.hasWayBack) ? 'connected' : 'no-gnd' } as const;

  if (toBoard) {
    const { stages, plusWay, runs, end } = toBoard;
    if (!isGrounded) return { ...lead, plusWay };
    const charging = findCharging(board, circuit, loadOfBoard(board), { ...atPlus, homes: reached });
    return { ...lead, plusWay, input: findInputAt(board, end), stages, ...(runs ? { runs } : {}), ...(charging ? { charging } : {}) };
  }
  const [first] = [...fed, ...connectors];
  if (first) return { ...lead, plusWay: first.plusWay };
  if (rail) return { ...common, state: isGrounded ? 'connected' : 'no-gnd' };
  const waitsFor = findSilentConnector(circuit, part, ends, pinLoads);
  return { ...common, state: 'open', ...(waitsFor ? { waitsFor } : {}) };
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
