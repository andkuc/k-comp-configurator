// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply nets of the board that a circuit joins with GND, whatever feeds the board (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef, CircuitPartInstance, SupplyShort } from '../../types';
import { isSupplyNetId } from '../board-nets';
import { findShort } from './source-short';

const GND = 'NET_GND';

export interface RailShort extends SupplyShort {
  readonly net: CircuitNetDef;
  /** The first part on the way. */
  readonly via: CircuitPartInstance;
}

/** Whether `a` goes through all parts of `b` and through more. Then `b` is the mistake, and `a` is gone without it. */
const leadsThrough = (a: RailShort, b: RailShort): boolean => a.refs.length > b.refs.length && b.refs.every((ref) => a.refs.includes(ref));

/**
 * Short circuits of 5 V, 3.3 V, `VIN` and the jack. `VIN` and the jack count although no source may be drawn there, because an adapter
 * can be plugged in all the same.
 */
export function listRailShorts(board: BoardProfile, circuit: CircuitDocument | null | undefined): RailShort[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const shorts = circuit.nets.filter(({ id }) => isSupplyNetId(id)).flatMap((net): RailShort[] => {
    const short = findShort(circuit, [net.id], [GND]);
    const via = circuit.parts.find((p) => p.refDes === short?.refs[0]);
    return short && via ? [{ ...short, net, via }] : [];
  });
  return shorts.filter((short) => !shorts.some((other) => leadsThrough(short, other)));
}
