// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The highest voltage that can arrive at each signal pin, and what the pin takes (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitNetDef } from '../../types';
import { createVoltageSearch, type Arrival } from './highest-voltage';
import { isSignalNet } from './pin-loads';

/** What a chip takes beyond its supply: 0.3 V for the ESP32-S3, 0.5 V for the ATmega328P and the ATtiny85. The smaller value suits all. */
const BEYOND_SUPPLY_V = 0.3;

export const pinLimitV = (board: BoardProfile): number => board.electrical.logicVoltage + BEYOND_SUPPLY_V;

/** A signal pin with the highest voltage that can arrive there while the pin itself is open. */
export interface PinVoltage extends Arrival {
  readonly net: CircuitNetDef;
}

export function listPinVoltages(board: BoardProfile, circuit: CircuitDocument | null | undefined): PinVoltage[] {
  if (!circuit || circuit.boardId !== board.id) return [];
  const highestAt = createVoltageSearch(board, circuit);
  return circuit.nets.filter(isSignalNet).flatMap((net): PinVoltage[] => {
    const arrival = highestAt(net.id);
    return arrival ? [{ net, ...arrival }] : [];
  });
}
