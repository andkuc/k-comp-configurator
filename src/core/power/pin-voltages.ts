// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The highest voltage that can arrive at a signal pin from a battery, an adapter, a regulator or a rail of the board (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';
import { listRailVoltages, resolveBoardNet } from '../board-nets';
import { findPinBehindJack } from './battery-monitor';
import { loadMaOf } from './connector-loads';
import { solveNetwork } from './network';
import { contactPath, isWired, kindOfPart, pathsThrough, sourcePath, wiredPart, type PartPath } from './part-paths';
import { isSignalNet } from './pin-loads';
import { isSourcePart } from './source';
import { fixedRegulatorV } from './steps';
import { freshVoltage } from './supply-report';
import { walk, type Way } from './ways';

const GND = 'NET_GND';

/** What a chip takes beyond its supply: 0.3 V for the ESP32-S3, 0.5 V for the ATmega328P and the ATtiny85. The smaller value suits all. */
const BEYOND_SUPPLY_V = 0.3;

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

/** A way through a part, or through a diode on the board: that one belongs to no part. */
interface Passage extends PartPath {
  readonly part?: CircuitPartInstance;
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

/** What a regulator makes at its output, once it is fed. */
function listRegulated(circuit: CircuitDocument, rails: ReadonlyMap<string, number>): Array<{ readonly part: CircuitPartInstance; readonly netId: string; readonly volts: number }> {
  return circuit.parts.flatMap((part) => {
    const volts = fixedRegulatorV(part);
    const { IN, OUT, GND: ground } = part.pinNets;
    return volts !== null && IN && OUT && ground === GND && !rails.has(OUT) ? [{ part, netId: OUT, volts }] : [];
  });
}

/** All ways from a net through these parts. None leads on from a net of `stops`. */
function waysFrom(start: string, passages: ReadonlyArray<Passage>, stops: { readonly has: (netId: string) => boolean }): Array<Way<Passage, string>> {
  return walk(start, (net) => (net !== start && stops.has(net) ? [] : passages.flatMap((p) => {
    if (p.from === net) return [{ to: p.to, stage: p }];
    return p.to === net && !p.oneWay ? [{ to: p.from, stage: p }] : [];
  })));
}

/** A net with a voltage of its own, and what makes it. `closed`: the contacts in the minus wire of a battery. */
interface Origin {
  readonly netId: string;
  readonly from: PinVoltage['from'];
  readonly closed?: ReadonlyArray<Passage>;
}

/**
 * For every signal pin the highest voltage that can arrive. Which contacts are closed nobody knows, so each way from an origin to
 * the pin counts: the contacts on it are closed, all others open, and then the voltage at the open pin is calculated as in the
 * multimeter. So a divider, a pull-down or an LED beside the pin has its effect.
 */
export function listPinVoltages(board: BoardProfile, circuit: CircuitDocument | null | undefined): PinVoltage[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const rails = listRailVoltages(board);
  const regulated = listRegulated(circuit, rails);
  const fixed = new Map([...rails, ...regulated.map(({ netId, volts }) => [netId, volts] as const)]);
  const passages: Passage[] = [...circuit.parts.flatMap((part) => passagesOf(circuit, part).map((path) => ({ ...path, part }))), ...passagesOnBoard(board)].filter(isWired);
  const sources = circuit.parts.filter(isSourcePart);

  const origins: Origin[] = [
    ...circuit.nets.filter(({ id }) => id !== GND && rails.has(id)).map((rail) => ({ netId: rail.id, from: { rail } })),
    ...regulated.map(({ netId, part }) => ({ netId, from: { part } })),
    ...sources.flatMap((part): Origin[] => {
      const { '+': plus, '-': minus } = part.pinNets;
      // Without its minus at GND a source has no voltage against the board.
      const home = minus && waysFrom(minus, passages, fixed).find(({ end }) => end === GND);
      return plus && home ? [{ netId: plus, from: { part }, closed: home.stages }] : [];
    })
  ];
  const voltageAt = (netId: string, closed: ReadonlyArray<Passage>): number => {
    const solution = solveNetwork(passages.filter((p) => !p.isContact || closed.includes(p)), fixed);
    // A MOSFET that is neither on nor off: no voltage is certain, so nothing is claimed.
    return 'undecided' in solution ? 0 : solution.voltages.get(netId) ?? 0;
  };

  // A way ends where the next origin is: behind it that one counts.
  const stops = new Set(origins.map(({ netId }) => netId)).add(GND);
  const wires = passages.filter(({ part }) => !part || !sources.includes(part));
  const arrivals = origins.flatMap(({ netId, from, closed = [] }) => waysFrom(netId, wires, stops).map(({ end, stages }) => ({ end, stages, from, closed })));
  return circuit.nets.filter(isSignalNet).flatMap((net): PinVoltage[] => {
    const found = arrivals.filter(({ end }) => end === net.id).map(({ stages, from, closed }) => ({
      net,
      volts: voltageAt(net.id, [...stages, ...closed]),
      from,
      via: stages[stages.length - 1]?.part ?? ('part' in from ? from.part : null)
    }));
    const [highest] = found.sort((a, b) => b.volts - a.volts);
    return highest?.via ? [{ ...highest, via: highest.via }] : [];
  });
}
