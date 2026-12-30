// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Small circuits on a Shield, for tests of what the Shield does with them: an LED, a motor on a MOSFET, a voltage divider and a button
import { addDiscretePart, createEmptyCircuit } from '../../core/circuit';
import { createShieldFromBoard } from '../../core/shield';
import type { BoardProfile, CircuitDocument, CircuitNetDef, ShieldDocument } from '../../types';
import { placedAt, withModules } from './section-scenes';

type PartOptions = NonNullable<Parameters<typeof addDiscretePart>[2]>;
type PlacedPart = readonly [partDefId: string, options: PartOptions, xUm: number, yUm: number];
interface Block {
  readonly parts: ReadonlyArray<PlacedPart>;
  readonly nets: ReadonlyArray<CircuitNetDef>;
}

const net = (id: string, label: string, extra: Partial<CircuitNetDef> = {}): CircuitNetDef =>
  ({ id, label, kind: 'signal', scope: 'circuit-internal', boardPinIds: [], ...extra });
const ohm = (resistanceOhm: number, from: string, to: string): PartOptions => ({ params: { resistanceOhm }, pinNets: { '1': from, '2': to } });

/** A green LED with 300 Ω, from the net `pin` to GND: 9.7 mA at 5 V. */
export const ledOn = (pin: string, xUm: number, yUm: number): Block => ({
  parts: [
    ['resistor', ohm(300, pin, 'NET_LED'), xUm, yUm],
    ['led', { pinNets: { A: 'NET_LED', K: 'NET_GND' } }, xUm + 10_160, yUm]
  ],
  nets: [net('NET_LED', 'LED_A')]
});

/** An N-MOSFET that switches a 12 V motor at a terminal, with its gate resistors and a flyback diode. */
export const motorOn = (pin: string, xUm: number, yUm: number, maxCurrentMa = 1200): Block => ({
  parts: [
    ['resistor', ohm(220, pin, 'NET_GATE'), xUm, yUm],
    ['resistor', ohm(10_000, 'NET_GATE', 'NET_GND'), xUm, yUm + 5_080],
    ['nmos', { pinNets: { G: 'NET_GATE', D: 'NET_DRAIN', S: 'NET_GND' } }, xUm + 12_700, yUm],
    ['terminal', { pinNets: { '1': 'NET_LOAD', '2': 'NET_DRAIN' } }, xUm + 12_700, yUm + 8_890],
    ['diode', { pinNets: { A: 'NET_DRAIN', K: 'NET_LOAD' } }, xUm, yUm + 10_160]
  ],
  nets: [
    net('NET_GATE', 'MOTOR_G', { maxCurrentMa: 25 }),
    net('NET_DRAIN', 'MOTOR_D', { kind: 'power', maxCurrentMa, nominalVoltageV: 12 }),
    net('NET_LOAD', '+12V_LOAD', { kind: 'power', maxCurrentMa, nominalVoltageV: 12 })
  ]
});

/** 39 kΩ and 10 kΩ with a filter capacitor, from a test point (`NET_IN`) to the net `pin`: a factor of 4.9. */
export const dividerOn = (pin: string, xUm: number, yUm: number): Block => ({
  parts: [
    ['resistor', ohm(39_000, 'NET_IN', pin), xUm, yUm],
    ['resistor', ohm(10_000, pin, 'NET_GND'), xUm, yUm + 5_080],
    ['capacitor-ceramic', { pinNets: { '1': pin, '2': 'NET_GND' } }, xUm + 10_160, yUm + 5_080],
    ['testpoint', { pinNets: { '1': 'NET_IN' } }, xUm - 8_890, yUm]
  ],
  nets: [net('NET_IN', 'IN')]
});

/** A button to GND with a pull-up of 10 kΩ to `rail` and 100 nF. */
export const buttonOn = (pin: string, xUm: number, yUm: number, rail = 'NET_5V'): Block => ({
  parts: [
    ['button', { pinNets: { '1': pin, '2': 'NET_GND' } }, xUm, yUm],
    ['resistor', ohm(10_000, rail, pin), xUm + 11_430, yUm],
    ['capacitor-ceramic', { pinNets: { '1': pin, '2': 'NET_GND' } }, xUm + 11_430, yUm + 5_080]
  ],
  nets: []
});

/** All of these in one circuit. */
export function circuitWith(board: BoardProfile, ...blocks: ReadonlyArray<Block>): CircuitDocument {
  const filled = blocks.flatMap((b) => b.parts).reduce((circuit, [partDefId, options]) => addDiscretePart(circuit, partDefId, options).doc, createEmptyCircuit(board.id));
  return { ...filled, nets: blocks.flatMap((b) => b.nets) };
}

/** The Shield that the app makes of these circuits, with every part at its place. */
export function shieldWith(board: BoardProfile, ...blocks: ReadonlyArray<Block>): ShieldDocument {
  const circuit = circuitWith(board, ...blocks);
  const places = blocks.flatMap((b) => b.parts).map(([, , xUm, yUm], i) => [circuit.parts[i].id, { xUm, yUm, rotationDeg: 0 }]);
  return placedAt(withModules(board, createShieldFromBoard(board), [], circuit), Object.fromEntries(places));
}
