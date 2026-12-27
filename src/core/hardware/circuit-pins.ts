// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which board pins the parts of a circuit hang on, and which pins an automatic choice may take (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitPartInstance, OnboardPinUsageEntry, PinClaim, SuitableBoardPin } from '../../types';
import { t } from '../../i18n/index';
import { resolveBoardNet } from '../board-nets';

/** Pins with parts of the circuit on them. Supply pins, GND and RESET serve any number and are left out. */
function listPartsOnPins(board: BoardProfile, circuit: CircuitDocument | null | undefined): Map<string, CircuitPartInstance[]> {
  const pins = new Map<string, CircuitPartInstance[]>();
  if (!circuit || circuit.boardId !== board.id || circuit.parts.length === 0) return pins;
  const partsOnNet = new Map<string, CircuitPartInstance[]>();
  for (const part of circuit.parts) {
    for (const netId of new Set(Object.values(part.pinNets))) partsOnNet.set(netId, [...(partsOnNet.get(netId) ?? []), part]);
  }
  for (const pinId of Object.keys(board.pins)) {
    const { id, kind } = resolveBoardNet(board, pinId);
    const parts = partsOnNet.get(id);
    if (parts && (kind === 'signal' || kind === 'i2c')) pins.set(pinId, parts);
  }
  return pins;
}

/** The same pins, each with the names of the parts. */
export function listCircuitPins(board: BoardProfile, circuit: CircuitDocument | null | undefined): Map<string, string[]> {
  return new Map([...listPartsOnPins(board, circuit)].map(([pinId, parts]) => [pinId, parts.map((p) => p.refDes)]));
}

/** Everything on a board pin, for what the user is shown (#197). */
export interface PinOccupancy {
  /** Module, Shield or the divider of a battery. */
  readonly claim: PinClaim | null;
  readonly onboard: OnboardPinUsageEntry | null;
  /** Names of the circuit parts, empty without any. */
  readonly parts: ReadonlyArray<string>;
  /** Circuit part a click on the pin selects; `null` when there is none. */
  readonly partId: string | null;
  /** Not reserved, and nothing is on it: the pins the numbers of free pins count. */
  readonly isFree: boolean;
}

/** LEDs and diodes are numbered D1, D2, … like the pins of some boards. */
function kindOfDiode(partDefId: string): string {
  if (partDefId === 'led' || partDefId === 'rgb-led') return 'LED';
  return partDefId === 'diode' ? t('supply.diode') : '';
}

/** Name of a part beside a pin; one that is also the name of a pin says what the part is: "D1 (LED)". */
function nameAtPin(board: BoardProfile, part: CircuitPartInstance): string {
  const kind = board.pins[part.refDes] ? kindOfDiode(part.partDefId) : '';
  return kind ? `${part.refDes} (${kind})` : part.refDes;
}

export function createPinOccupancy(
  board: BoardProfile,
  circuit: CircuitDocument | null | undefined,
  claims: Readonly<Record<string, PinClaim>>,
  onboard: Readonly<Record<string, OnboardPinUsageEntry>>
): (pinId: string) => PinOccupancy {
  const partsOnPins = listPartsOnPins(board, circuit);
  return (pinId) => {
    const claim = claims[pinId] ?? null;
    const parts = partsOnPins.get(pinId) ?? [];
    const source = circuit?.parts.find((p) => claim?.instanceId === circuitClaimId(p.id));
    return {
      claim,
      onboard: onboard[pinId] ?? null,
      parts: parts.map((p) => nameAtPin(board, p)),
      partId: (source ?? parts[0])?.id ?? null,
      isFree: !board.pins[pinId]?.blocked && !claim && !onboard[pinId] && parts.length === 0
    };
  };
}

/** `instanceId` of a pin claim that belongs to a part of the circuit and not to a module. */
export const circuitClaimId = (partId: string): string => `circuit:${partId}`;

/** `text` with the names of the circuit parts behind it: "Temperature (DQ) · R1, C1". */
export function withPartNames(text: string, parts: ReadonlyArray<string>): string {
  return [text, parts.join(', ')].filter(Boolean).join(' · ');
}

/**
 * The parts of the circuit on a pin, as a choice of a pin for these capabilities sees them. What is connected to a bus belongs
 * together, so the pull-ups of the I2C lines do not keep a module of the bus away.
 */
export function createCircuitPinLookup(
  board: BoardProfile,
  circuit: CircuitDocument | null | undefined,
  allowed: ReadonlyArray<string>
): (pinId: string) => ReadonlyArray<string> | null {
  const isForBus = allowed.includes('I2C_SDA') || allowed.includes('I2C_SCL');
  const pins = isForBus ? new Map<string, string[]>() : listCircuitPins(board, circuit);
  return (pinId) => pins.get(pinId) ?? null;
}

/** True for a pin that may be chosen without asking. By hand a module can also share a pin with parts of the circuit, such as its pull-up. */
export function isFreePin(pin: Pick<SuitableBoardPin, 'takenBy' | 'onboardBy' | 'circuitBy'>): boolean {
  return !pin.takenBy && !pin.onboardBy && !pin.circuitBy;
}
