// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Picks the analog pin for a battery measurement (100% DOM-Free)
import { boardOf } from '../../boards';
import type { Design } from '../../types';
import { listAdcPins } from '../power';
import { listCircuitPins } from './circuit-pins';
import { getSuitableBoardPins } from './pin-choice';

/**
 * A pin nobody uses: no module, no Shield, no onboard part and no wire of the circuit. ADC2 is left out even while the
 * radio is off, because the measurement would fail as soon as Wi-Fi is switched on. Pins behind a DIP switch come last.
 */
export function pickBatteryPin(design: Design): string | null {
  const board = boardOf(design);
  const usable = new Set(listAdcPins(board));
  const wired = listCircuitPins(board, design.circuit);
  const free = getSuitableBoardPins(design, { spec: { id: 'ADC', role: 'ANALOG', allowedTypes: ['ANALOG'] }, def: null })
    .filter((p) => usable.has(p.id) && !p.takenBy && !p.onboardBy && !p.shared && !p.strapping && p.adcChannel !== 'ADC2')
    .filter((p) => !wired.has(p.id));
  return (free.find((p) => !p.dip) ?? free[0])?.id ?? null;
}
