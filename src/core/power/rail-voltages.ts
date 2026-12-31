// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 5 V and 3.3 V of the board, when a circuit can bring more voltage there than they take (100% DOM-Free)
import type { BoardProfile, CircuitDocument, RaisedRail } from '../../types';
import { findInputAt, listRailVoltages, maxInputVoltage, resolveBoardNet } from '../board-nets';
import { createVoltageSearch } from './highest-voltage';

/** What the parts on a rail take beyond its voltage, when the board says nothing: those for 3.3 V are made for up to 3.6 V. */
const BEYOND_RAIL_V = 0.3;
/** Board and modules take at least so much from a rail. What brings less, like a pull-up or a divider, cannot lift it. */
const RAIL_DRAW_MA = 10;

/** `modulePinIds` are the board pins that modules hang on: they get the voltage of the rail, too, and may take less than the board. */
export function listRaisedRails(board: BoardProfile, circuit: CircuitDocument | null | undefined, modulePinIds: ReadonlyArray<string>): RaisedRail[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const { atRail } = createVoltageSearch(board, circuit);
  const volts = listRailVoltages(board);
  return circuit.nets.flatMap((net): RaisedRail[] => {
    const nominalV = volts.get(net.id);
    if (!nominalV) return []; // GND, or no rail at all
    const input = findInputAt(board, net.id);
    const hasModules = modulePinIds.some((id) => resolveBoardNet(board, id).id === net.id);
    const limitV = (input && maxInputVoltage(input, hasModules)) ?? nominalV + BEYOND_RAIL_V;
    const arrival = atRail(net.id, { drainOhm: (nominalV / RAIL_DRAW_MA) * 1000, atLeastV: limitV });
    return arrival ? [{ net, limitV, ...arrival }] : [];
  });
}
