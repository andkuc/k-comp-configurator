// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The highest voltage that can arrive at a signal pin from a battery, an adapter, a regulator or a rail of the board (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { listRailVoltages, resolveBoardNet } from '../board-nets';
import { findPinBehindJack } from './battery-monitor';
import { loadMaOf } from './connector-loads';
import { currentMaInto, solveNetwork, type Settled } from './network';
import { contactPath, isSource, isWired, kindOfPart, pathsThrough, sourcePath, wiredPart, type PartPath, type Passage } from './part-paths';
import { isSignalNet } from './pin-loads';
import { listRegulated } from './regulated';
import { freshVoltage } from './supply-report';

const GND = 'NET_GND';

/** What a chip takes beyond its supply: 0.3 V for the ESP32-S3, 0.5 V for the ATmega328P and the ATtiny85. The smaller value suits all. */
const BEYOND_SUPPLY_V = 0.3;

/** What an open pin draws itself: about 1 µA at 10 V. So a battery without a way home brings it no voltage. */
const PIN_OHM = 10_000_000;
/** Below this nothing has arrived. */
const MIN_V = 0.1;

export const pinLimitV = (board: BoardProfile): number => board.electrical.logicVoltage + BEYOND_SUPPLY_V;

/** A signal pin with the highest voltage that can arrive there while the pin itself is open. */
export interface PinVoltage {
  readonly net: CircuitNetDef;
  readonly volts: number;
  /** The battery, adapter or regulator it comes from, or the rail of the board. */
  readonly from: { readonly part: CircuitPartInstance } | { readonly rail: CircuitNetDef };
  /** The part that is wired to the pin. */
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

/** Follows the current from a pin back to where it comes from. */
function findOrigin(pin: string, setting: Setting, railAt: (netId: string) => CircuitNetDef | undefined): PinVoltage['from'] | undefined {
  let net = pin;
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
 * For every signal pin the highest voltage that can arrive. Nobody knows how the switches of a circuit stand, so all their positions
 * are tried, and for each the voltage at the open pin is calculated as in the multimeter. So a divider, a pull-down or an LED beside
 * the pin has its effect, and a slide switch never joins its two sides. What a regulator makes follows from its input in the same way.
 */
export function listPinVoltages(board: BoardProfile, circuit: CircuitDocument | null | undefined): PinVoltage[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const rails = listRailVoltages(board);
  const drawn: Wiring = [...circuit.parts.flatMap((part) => passagesOf(circuit, part).map((path) => ({ ...path, part }))), ...passagesOnBoard(board)].filter(isWired);
  const wiring: Wiring = [...drawn, ...listRegulated(circuit, drawn, rails, (netId, feeds, enoughV) => findHighest(netId, [...drawn, ...feeds], rails, enoughV).volts)];
  const railAt = (netId: string): CircuitNetDef | undefined => (rails.has(netId) && netId !== GND ? circuit.nets.find(({ id }) => id === netId) : undefined);
  return circuit.nets.filter(isSignalNet).flatMap((net): PinVoltage[] => {
    const highest = findHighest(net.id, wiring, rails);
    const from = highest.volts < MIN_V ? undefined : findOrigin(net.id, highest, railAt);
    const via = feederOf(net.id, highest)?.part;
    return from && via ? [{ net, volts: highest.volts, from, via }] : [];
  });
}
