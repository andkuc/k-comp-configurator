// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The highest voltage that can arrive at a net from a battery, an adapter, a regulator or a rail of the board, and where it comes from (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { listRailVoltages, resolveBoardNet } from '../board-nets';
import { findPinBehindJack } from './battery-monitor';
import { loadMaOf } from './connector-loads';
import { currentMaInto, solveNetwork, type Settled } from './network';
import { contactPath, isSource, isWired, kindOfPart, pathsThrough, sourcePath, wiredPart, type PartPath, type Passage } from './part-paths';
import { listRegulated } from './regulated';
import { freshVoltage } from './supply-report';

const GND = 'NET_GND';

/** What an open pin draws itself: about 1 µA at 10 V. So a battery without a way home brings it no voltage. */
const PIN_OHM = 10_000_000;
/** Below this nothing has arrived. */
const MIN_V = 0.1;

export interface Arrival {
  readonly volts: number;
  /** The battery, adapter or regulator it comes from, or the rail of the board. */
  readonly from: { readonly part: CircuitPartInstance } | { readonly rail: CircuitNetDef };
  /** The part that is wired to the net. */
  readonly via: CircuitPartInstance;
}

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
  readonly closed: Wiring;
  /** `null` with a MOSFET that is neither on nor off: no voltage is certain, so nothing is claimed. */
  readonly solution: Settled | null;
}

/** So many switches are tried in all their positions together. With more of them, one group comes after the other. */
const SWITCHES_AT_ONCE = 8;

/** The positions of all switches around a net that bring it the highest voltage, or the first ones that bring `enoughV`. */
function findHighest(netId: string, wiring: Wiring, rails: ReadonlyMap<string, number>, enoughV = Infinity): Setting {
  const around = listAround(netId, wiring, rails);
  const settingWith = (turned: ReadonlyArray<CircuitPartInstance>): Setting => {
    const isClosed = ({ part, closedIn }: Passage): boolean => closedIn === undefined || closedIn === (part && turned.includes(part) ? 1 : 0);
    const closed: Wiring = [...around.filter(isClosed), { from: netId, to: GND, ohm: PIN_OHM, dropV: 0 }];
    const solution = solveNetwork(closed, rails);
    return 'undecided' in solution ? { turned, volts: 0, closed, solution: null } : { turned, volts: solution.voltages.get(netId) ?? 0, closed, solution };
  };
  const switches = [...new Set(around.flatMap(({ part, closedIn }) => (part && closedIn !== undefined ? [part] : [])))];
  // More than all sources in a row on top of the highest rail never arrives, and mostly the first switches bring that already.
  const highestRail = Math.max(0, ...around.flatMap(({ from, to }) => [rails.get(from) ?? 0, rails.get(to) ?? 0]));
  const most = Math.min(enoughV, around.filter(isSource).reduce((sum, { dropV }) => sum - dropV, highestRail) - 0.01);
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

/** Follows the current from a net back to where it comes from. */
function findOrigin(netId: string, setting: Setting, railAt: (netId: string) => CircuitNetDef | undefined): Arrival['from'] | undefined {
  let net = netId;
  // It passes nothing twice, so there are never more steps than ways.
  for (let step = 0; step < setting.closed.length; step++) {
    const rail = railAt(net);
    if (rail) return { rail };
    const feeder = feederOf(net, setting);
    if (!feeder) return undefined;
    if (feeder.part && isSource(feeder)) return { part: feeder.part };
    net = feeder.from === net ? feeder.to : feeder.from;
  }
  return undefined;
}

/**
 * A search for the highest voltage that can arrive at a net of the circuit, `null` when none does. Nobody knows how the switches stand,
 * so all their positions are tried, and for each the voltage at the open net is calculated as in the multimeter. So a divider, a
 * pull-down or an LED beside it has its effect, and a slide switch never joins its two sides. What a regulator makes follows from its
 * input in the same way.
 */
export function createVoltageSearch(board: BoardProfile, circuit: CircuitDocument): (netId: string) => Arrival | null {
  const rails = listRailVoltages(board);
  const drawn: Wiring = [...circuit.parts.flatMap((part) => passagesOf(circuit, part).map((path) => ({ ...path, part }))), ...passagesOnBoard(board)].filter(isWired);
  const wiring: Wiring = [...drawn, ...listRegulated(circuit, drawn, rails, (netId, feeds, enoughV) => findHighest(netId, [...drawn, ...feeds], rails, enoughV).volts)];
  const railAt = (netId: string): CircuitNetDef | undefined => (rails.has(netId) && netId !== GND ? circuit.nets.find(({ id }) => id === netId) : undefined);
  return (netId) => {
    const highest = findHighest(netId, wiring, rails);
    const from = highest.volts < MIN_V ? undefined : findOrigin(netId, highest, railAt);
    const via = feederOf(netId, highest)?.part;
    return from && via ? { volts: highest.volts, from, via } : null;
  };
}
