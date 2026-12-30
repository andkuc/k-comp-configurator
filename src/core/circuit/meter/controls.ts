// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What can be switched at the virtual multimeter: pins of the board and buttons of the circuit
import type { BoardProfile, CircuitDocument } from '../../../types';
import { listWirableSignalPins } from '../../board-nets';
import { isSourcePart } from '../../power';
import { getDiscretePartDef } from '../parts-registry';

/** What the program does with a pin. With `INPUT` the pin drives nothing: every pin starts like that after a reset. */
export type PinState = 'INPUT' | 'HIGH' | 'LOW';
export const PIN_STATES: ReadonlyArray<PinState> = ['INPUT', 'HIGH', 'LOW'];

export interface PinControl {
  readonly kind: 'pin';
  readonly pinId: string;
  readonly netId: string;
  readonly state: PinState;
}

export interface ButtonControl {
  readonly kind: 'button';
  readonly partId: string;
  readonly label: string;
  readonly isPressed: boolean;
}

export type MeterControl = PinControl | ButtonControl;

/**
 * One control for each signal pin that a part of the circuit is wired to. Only the program knows whether such a pin reads
 * or writes, so nothing is guessed here: a pin is `INPUT` until somebody switches it. A battery or adapter right at a pin
 * decides its voltage, and nobody can switch the RESET pin.
 */
export function listPinControls(board: BoardProfile, circuit: CircuitDocument, pinStates: Readonly<Record<string, PinState>>): PinControl[] {
  const netsOf = (parts: CircuitDocument['parts']): Set<string> => new Set(parts.flatMap((p) => Object.values(p.pinNets)));
  const [wired, atSource] = [netsOf(circuit.parts), netsOf(circuit.parts.filter(isSourcePart))];
  return listWirableSignalPins(board)
    .filter(({ net }) => net.kind !== 'reset' && wired.has(net.id) && !atSource.has(net.id))
    .map(({ pinId, net }) => ({ kind: 'pin', pinId, netId: net.id, state: pinStates[pinId] ?? 'INPUT' }));
}

export function listButtonControls(circuit: CircuitDocument, pressed: ReadonlySet<string>): ButtonControl[] {
  return circuit.parts
    .filter((p) => getDiscretePartDef(p.partDefId, circuit.customParts)?.modelKind === 'switch-momentary')
    .map((p) => ({ kind: 'button', partId: p.id, label: `${p.refDes} (${p.valueLabel})`, isPressed: pressed.has(p.id) }));
}
