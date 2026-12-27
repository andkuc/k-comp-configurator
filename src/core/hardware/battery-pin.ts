// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Picks the analog pin for a battery measurement (100% DOM-Free)
import { getActiveBoard } from '../../boards';
import type { CircuitDocument } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { listAdcPins } from '../power';
import { getSuitableBoardPins } from './pin-allocator';

/**
 * A pin nobody uses: no module, no Shield, no onboard part and no wire of the circuit. ADC2 is left out even while the
 * radio is off, because the measurement would fail as soon as Wi-Fi is switched on. Pins behind a DIP switch come last.
 */
export function pickBatteryPin(circuit: CircuitDocument | null): string | null {
  const board = getActiveBoard();
  const usable = new Set(listAdcPins(board));
  const wired = new Set((circuit?.parts ?? []).flatMap((p) => Object.values(p.pinNets)));
  const free = getSuitableBoardPins({ id: 'ADC', role: 'ANALOG', allowedTypes: ['ANALOG'] })
    .filter((p) => usable.has(p.id) && !p.takenBy && !p.onboardBy && !p.shared && !p.strapping && p.adcChannel !== 'ADC2')
    .filter((p) => !wired.has(resolveBoardNet(board, p.id).id));
  return (free.find((p) => !p.dip) ?? free[0])?.id ?? null;
}
