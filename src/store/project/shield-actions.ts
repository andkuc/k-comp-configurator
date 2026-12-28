// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Shield of the project
import type { CircuitDocument, ShieldDocument } from '../../types';
import { changeProject } from './change';

/**
 * Stores what the Shield workspace worked out, with the circuit if a step changed that too. The workspace has undo steps of its
 * own and draws its canvas at once; everything else follows after a run of quick steps.
 */
export function setShield(shield: ShieldDocument, circuit?: CircuitDocument | null): void {
  changeProject((p) => {
    p.shield = shield;
    if (circuit) p.circuit = circuit;
  }, { step: false, redraw: 'soon' });
}
