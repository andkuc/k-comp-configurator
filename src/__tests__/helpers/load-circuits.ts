// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Circuits with a battery and its lead, written down as parts and the names of their nets (K-Comp V2)
import { addDiscretePart, createEmptyCircuit } from '../../core/circuit';
import type { CircuitDocument, CircuitNetDef, CircuitPartInstance } from '../../types';

const BOARD_NETS: Readonly<Record<string, CircuitNetDef['kind']>> = { GND: 'gnd', '5V': 'power', DC_IN: 'power', VIN: 'power', '3V3': 'power', D5: 'signal', D6: 'signal' };
export type Pins = CircuitPartInstance['pinNets'];
export type Placed = readonly [partDefId: string, pins: Pins, params?: CircuitPartInstance['params']];

/** Net names without `NET_`; those of `BOARD_NETS` are the ones of the board. */
export function circuitOf(...placed: ReadonlyArray<Placed>): CircuitDocument {
  const id = (net: string): string => `NET_${net}`;
  const doc = placed.reduce((d, [partDefId, pins, params]) =>
    addDiscretePart(d, partDefId, { params, pinNets: Object.fromEntries(Object.entries(pins).map(([pin, net]) => [pin, id(net)])) }).doc, createEmptyCircuit('kcomp-v2'));
  const names = [...new Set(placed.flatMap(([, pins]) => Object.values(pins)))];
  return {
    ...doc,
    nets: names.map((name) => ({ id: id(name), label: name, kind: BOARD_NETS[name] ?? 'signal', scope: BOARD_NETS[name] ? 'board' : 'circuit-internal', boardPinIds: [] }))
  };
}
export const battery = (plus: string, minus = 'GND', params: CircuitPartInstance['params'] = { cells: 4 }): Placed => ['battery', { '+': plus, '-': minus }, params];
export const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }, { fuseModel: 'MF-R050' }];
export const diode = (a: string, k: string, diodeType = '1N5819'): Placed => ['diode', { A: a, K: k }, { diodeType }];
/** Its middle contact is joined with `first` or with `second`. */
export const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
export const to5V = (from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel: 'LM7805' }];
export const terminal = (pins: Pins): Placed => ['terminal', pins, { pinCount: Object.keys(pins).length }];
export const resistor = (a: string, b: string, resistanceOhm: number): Placed => ['resistor', { '1': a, '2': b }, { resistanceOhm }];
/** A motor at a terminal between `plus` and a MOSFET, with its flyback diode. */
export const motor = (plus: string, drain: string): Placed[] => [
  terminal({ '1': plus, '2': drain }),
  diode(drain, plus),
  ['nmos', { G: 'D5', D: drain, S: 'GND' }]
];
export const relay = (com: string, no: string, nc?: string): Placed => ['relay', { COIL1: '5V', COIL2: 'KD', COM: com, NO: no, ...(nc ? { NC: nc } : {}) }];
