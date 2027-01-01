// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The highest voltage that can arrive at a net from a battery, an adapter, a regulator or a rail of the board, and where it comes from (100% DOM-Free)
import type { Arrival, BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { listRailVoltages, resolveBoardNet } from '../board-nets';
import { findPinBehindJack } from './battery-monitor';
import { loadMaOf } from './connector-loads';
import { currentMaInto, solveNetwork, type Settled } from './network';
import { contactPath, feedPath, isSource, isWired, kindOfPart, pathsThrough, sourcePath, wiredPart, type PartPath, type Passage } from './part-paths';
import { listRegulated } from './regulated';
import { freshVoltage } from './supply-report';

const GND = 'NET_GND';

/** What an open net draws itself: about 1 µA at 10 V. So a battery without a way home brings it no voltage. */
const PIN_OHM = 10_000_000;
/** So little of a voltage gets lost on the way at most, without a part that takes some. */
const LOST_V = 0.01;
/** Below this nothing has arrived. */
const MIN_V = 0.1;
/** Only GND holds its voltage. */
const NOTHING_FIXED: ReadonlyMap<string, number> = new Map();

function passagesOf(circuit: CircuitDocument, part: CircuitPartInstance): PartPath[] {
  const wired = wiredPart(part);
  const volts = freshVoltage(part);
  if (volts !== null) return [sourcePath(wired, volts)];
  const kind = kindOfPart(circuit, part.partDefId);
  if (kind !== 'connector') return [...pathsThrough(kind, wired)];
  // With a third wire nobody knows between which two the load hangs: the data line of an LED strip gets no voltage from it.
  const nets = [...new Set(Object.values(part.pinNets))];
  return loadMaOf(part) > 0 && nets.length === 2 ? [contactPath(nets[0], nets[1])] : [];
}

/** `VIN` lies behind a diode of the board and gets the voltage of the jack from there. */
function passagesOnBoard(board: BoardProfile): PartPath[] {
  return (board.powerInputs ?? []).filter((i) => i.connector === 'barrel-jack').flatMap((jack): PartPath[] => {
    const behind = findPinBehindJack(board, jack);
    return behind ? [{ ...contactPath(resolveBoardNet(board, jack.plusPin).id, behind.netId), dropV: behind.dropV, oneWay: true }] : [];
  });
}

type Wiring = ReadonlyArray<Passage>;

/** Everything that has a say in the voltage of a net: what hangs together with it, up to GND or a rail. The nearest comes first. */
function listAround(start: string, wiring: Wiring, rails: ReadonlyMap<string, number>): Wiring {
  const around = new Set<Passage>();
  // Grows while the loop runs: every new net is a place to go on from.
  const nets = new Set([start]);
  for (const net of nets) {
    if (net === GND || rails.has(net)) continue;
    for (const passage of wiring.filter(({ from, to }) => from === net || to === net)) {
      around.add(passage);
      for (const next of [passage.from, passage.to, passage.gate?.plus, passage.gate?.minus]) if (next) nets.add(next);
    }
  }
  return [...around];
}

/** The voltage at a net while the switches stand in one position each. */
interface Setting {
  /** The parts in position 1. All others are in position 0. */
  readonly turned: ReadonlyArray<CircuitPartInstance>;
  readonly volts: number;
  /** What lets current pass then. */
  readonly closed: Wiring;
  /** `null` with a MOSFET that is neither on nor off: no voltage is certain, so nothing is claimed. */
  readonly solution: Settled | null;
}

/** The voltages while these ways are closed. `drainOhm` is what the net itself draws. */
function settle(netId: string, turned: Setting['turned'], closed: Wiring, rails: ReadonlyMap<string, number>, drainOhm = PIN_OHM): Setting {
  const solution = solveNetwork([...closed, { from: netId, to: GND, ohm: drainOhm, dropV: 0 }], rails);
  return 'undecided' in solution ? { turned, volts: 0, closed, solution: null } : { turned, volts: solution.voltages.get(netId) ?? 0, closed, solution };
}

/** So many switches are tried in all their positions together. With more of them, one group comes after the other. */
const SWITCHES_AT_ONCE = 8;

/** The positions of all switches around a net that bring it the highest voltage, or the first ones that bring `enoughV`. */
function findHighest(netId: string, wiring: Wiring, rails: ReadonlyMap<string, number>, { enoughV = Infinity, drainOhm = PIN_OHM } = {}): Setting {
  const around = listAround(netId, wiring, rails);
  const settingWith = (turned: ReadonlyArray<CircuitPartInstance>): Setting => {
    const isClosed = ({ part, closedIn }: Passage): boolean => closedIn === undefined || closedIn === (part && turned.includes(part) ? 1 : 0);
    return settle(netId, turned, around.filter(isClosed), rails, drainOhm);
  };
  const switches = [...new Set(around.flatMap(({ part, closedIn }) => (part && closedIn !== undefined ? [part] : [])))];
  // More than all sources in a row on top of the highest rail never arrives, and mostly the first switches bring that already.
  const highestRail = Math.max(0, ...around.flatMap(({ from, to }) => [rails.get(from) ?? 0, rails.get(to) ?? 0]));
  const most = Math.min(enoughV, around.filter(isSource).reduce((sum, { dropV }) => sum - dropV, highestRail) - LOST_V);
  let highest = settingWith([]);
  for (let first = 0; first < switches.length; first += SWITCHES_AT_ONCE) {
    const group = switches.slice(first, first + SWITCHES_AT_ONCE);
    const before = highest.turned;
    // Each number stands for one choice: its binary digits say which switches of the group are turned.
    for (let choice = 1; choice < 2 ** group.length && highest.volts < most; choice++) {
      const next = settingWith([...before, ...group.filter((_, i) => choice & (1 << i))]);
      if (next.volts > highest.volts) highest = next;
    }
  }
  return highest;
}

/** What brings the most current to a net. */
function feederOf(netId: string, { closed, solution }: Setting): Passage | undefined {
  if (!solution) return undefined;
  const feeders = closed.filter(({ from, to }) => from === netId || to === netId).map((passage) => ({ passage, currentMa: currentMaInto(netId, passage, solution) }));
  return feeders.filter(({ currentMa }) => currentMa > 0).sort((x, y) => y.currentMa - x.currentMa)[0]?.passage;
}

/** What hangs together between the rails and GND, group by group: at a net, at a gate, or in one part, whose contacts move together. */
function listGroups(wiring: Wiring, rails: ReadonlyMap<string, number>): Wiring[] {
  const netsOf = ({ from, to, gate }: Passage): string[] => [from, to, gate?.plus ?? GND].filter((net) => net !== GND && !rails.has(net));
  const hangTogether = (a: Passage, b: Passage): boolean => (a.part !== undefined && a.part === b.part) || netsOf(a).some((net) => netsOf(b).includes(net));
  const groups: Wiring[] = [];
  for (const passage of wiring) {
    if (groups.some((group) => group.includes(passage))) continue;
    const group = new Set([passage]);
    // Grows while the loop runs: every new passage is one to go on from.
    for (const member of group) for (const other of wiring) if (hangTogether(member, other)) group.add(other);
    groups.push([...group]);
  }
  return groups;
}

/**
 * Without the groups that never lift a rail: they hang on one rail only, have no source, and draw nothing while every switch stands in
 * position 0. So that is their best position, and nobody has to try the others: a button with its pull-down, a relay with a lamp, a motor bridge.
 */
function withoutLoads(wiring: Wiring, rails: ReadonlyMap<string, number>): Wiring {
  const endsOf = (group: Wiring): string[] => [...new Set(group.flatMap(({ from, to }) => [from, to]))].filter((net) => net === GND || rails.has(net));
  const drawsAlways = (group: Wiring): boolean => listGroups(group.filter(({ closedIn }) => closedIn !== 1), rails).some((closed) => endsOf(closed).length > 1);
  const canLift = (group: Wiring): boolean => group.some(isSource) || endsOf(group).filter((net) => net !== GND).length > 1 || drawsAlways(group);
  return listGroups(wiring, rails).filter(canLift).flat();
}

type Origin = Omit<Arrival, 'volts'>;

/** Follows the current from a net back to where it comes from. `railAt` says which rail of the board makes the voltage at a net. */
function findOrigin(netId: string, setting: Setting, railAt: (netId: string, feeder: Passage | undefined) => CircuitNetDef | undefined): Origin | null {
  const passed: CircuitPartInstance[] = [];
  const arrival = (from: Arrival['from'], via: CircuitPartInstance | undefined): Origin | null =>
    (via ? { from, refs: [...new Set(passed.map(({ refDes }) => refDes))].reverse(), via } : null);
  let net = netId;
  // It passes nothing twice, so there are never more steps than ways.
  for (let step = 0; step <= setting.closed.length; step++) {
    const feeder = feederOf(net, setting);
    const rail = railAt(net, feeder);
    if (rail) return arrival({ rail }, passed[0]);
    if (!feeder) return null;
    if (feeder.part && isSource(feeder) && feeder.to === net) return arrival({ part: feeder.part }, passed[0] ?? feeder.part);
    if (feeder.part) passed.push(feeder.part);
    net = feeder.from === net ? feeder.to : feeder.from;
  }
  return null;
}

export interface VoltageSearch {
  /** At a signal pin, which draws nothing itself. The rails of the board hold their voltage. */
  readonly atPin: (netId: string) => Arrival | null;
  /**
   * At a rail of the board, leaving out what the board makes there itself. `null` as well when less than `atLeastV` is left there while
   * the rail draws current through `drainOhm`: that is what tells a lead from a pull-up. The answer is the voltage without this load.
   * The other rails deliver and take nothing back, so none keeps a stronger source down.
   */
  readonly atRail: (netId: string, needed: { readonly drainOhm: number; readonly atLeastV: number }) => Arrival | null;
}

/**
 * Looks for the highest voltage that can arrive at a net of the circuit, `null` when none does. Nobody knows how the switches stand,
 * so all their positions are tried, and for each the voltage at the open net is calculated from all ways at once. So a divider, a
 * pull-down or an LED beside it has its effect, and a slide switch never joins its two sides. What a regulator makes follows from its
 * input in the same way.
 */
export function createVoltageSearch(board: BoardProfile, circuit: CircuitDocument): VoltageSearch {
  const rails = listRailVoltages(board);
  const drawn: Wiring = [...circuit.parts.flatMap((part) => passagesOf(circuit, part).map((path) => ({ ...path, part }))), ...passagesOnBoard(board)].filter(isWired);
  const wiring: Wiring = [...drawn, ...listRegulated(circuit, drawn, rails, (netId, feeds, enoughV) => findHighest(netId, [...drawn, ...feeds], rails, { enoughV }).volts)];
  const railOf = (netId: string): CircuitNetDef | undefined => (rails.has(netId) && netId !== GND ? circuit.nets.find(({ id }) => id === netId) : undefined);
  return {
    atPin: (netId) => {
      const highest = findHighest(netId, wiring, rails);
      const origin = highest.volts < MIN_V ? null : findOrigin(netId, highest, railOf);
      return origin && { volts: highest.volts, ...origin };
    },
    atRail: (netId, { drainOhm, atLeastV }) => {
      const others = [...rails].filter(([id]) => id !== netId && id !== GND).map(([id, volts]) => feedPath(id, volts));
      const loaded = findHighest(netId, [...withoutLoads(wiring, rails), ...others], NOTHING_FIXED, { drainOhm });
      const origin = loaded.volts < atLeastV - LOST_V ? null : findOrigin(netId, loaded, (id, feeder) => (feeder && others.includes(feeder) ? railOf(id) : undefined));
      return origin && { volts: Math.max(loaded.volts, settle(netId, loaded.turned, loaded.closed, NOTHING_FIXED).volts), ...origin };
    }
  };
}
