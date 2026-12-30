// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What can be switched and turned at the virtual multimeter: pins of the board, buttons of the circuit and input voltages
import type { BoardProfile, ShieldDocument } from '../../types';
import { listWirableSignalPins } from '../board-nets';

/** What the program does with a pin. With `INPUT` the pin drives nothing: every pin starts like that after a reset. */
export type PinState = 'INPUT' | 'HIGH' | 'LOW';
export const PIN_STATES: ReadonlyArray<PinState> = ['INPUT', 'HIGH', 'LOW'];

export type DcInteractiveControl =
  | { readonly kind: 'voltage'; readonly id: string; readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly step: number }
  | { readonly kind: 'pin'; readonly id: string; readonly netId: string; readonly value: PinState }
  | { readonly kind: 'switch-press'; readonly id: string; readonly label: string; readonly value: boolean };

export type DcPinControl = Extract<DcInteractiveControl, { kind: 'pin' }>;

/**
 * One control for each signal pin that a part of the circuit is wired to. Only the program knows whether such a pin reads
 * or writes, so nothing is guessed here: a pin is `INPUT` until somebody switches it. A net that has a source keeps its
 * voltage, and nobody can switch the RESET pin.
 */
export function listPinControls(
  doc: ShieldDocument,
  board: BoardProfile,
  pinStates: Readonly<Record<string, PinState>>,
  hasSource: (netId: string) => boolean
): DcPinControl[] {
  const wiredNets = new Set(doc.parts.flatMap((p) => (p.sourceCircuitPartId ? Object.values(p.padNets) : [])));
  return listWirableSignalPins(board)
    .filter(({ net }) => net.kind !== 'reset' && wiredNets.has(net.id) && !hasSource(net.id))
    .map(({ pinId, net }) => ({ kind: 'pin', id: pinId, netId: net.id, value: pinStates[pinId] ?? 'INPUT' }));
}
