// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply nets of the board that a circuit joins with GND or with a rail of lower voltage, whatever feeds the board (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance, SupplyShort } from '../../types';
import { isSupplyNetId, listRailVoltages } from '../board-nets';
import { findShort } from './source-short';
import { RAIL_JOIN_STEPS, SHORT_STEPS } from './steps';

const GND = 'NET_GND';

export interface RailShort extends SupplyShort {
  readonly from: CircuitNetDef;
  /** GND, or the rail of lower voltage. */
  readonly to: CircuitNetDef;
  /** The first part on the way. */
  readonly via: CircuitPartInstance;
}

/** Whether `a` goes through all parts of `b` and through more. Then `b` is the mistake, and `a` is gone without it. */
const leadsThrough = (a: RailShort, b: RailShort): boolean => a.refs.length > b.refs.length && b.refs.every((ref) => a.refs.includes(ref));

/**
 * Short circuits of 5 V, 3.3 V, `VIN` and the jack. `VIN` and the jack count although no source may be drawn there, because an adapter
 * can be plugged in all the same. Which voltage they have then nobody knows, so nothing is said about joining them with a rail.
 */
export function listRailShorts(board: BoardProfile, circuit: CircuitDocument | null | undefined): RailShort[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const volts = listRailVoltages(board);
  const isLower = (a: CircuitNetDef, b: CircuitNetDef): boolean => (volts.get(a.id) ?? Infinity) < (volts.get(b.id) ?? 0);
  const shortBetween = (from: CircuitNetDef, to: CircuitNetDef): RailShort[] => {
    const short = findShort(circuit, [from.id], [to.id], to.id === GND ? SHORT_STEPS : RAIL_JOIN_STEPS);
    const via = circuit.parts.find((p) => p.refDes === short?.refs[0]);
    return short && via ? [{ ...short, from, to, via }] : [];
  };
  const shorts = circuit.nets.filter(({ id }) => isSupplyNetId(id))
    .flatMap((from) => circuit.nets.filter((to) => to.id === GND || isLower(to, from)).flatMap((to) => shortBetween(from, to)));
  return shorts.filter((short) => !shorts.some((other) => leadsThrough(short, other)));
}
