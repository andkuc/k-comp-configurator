// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How a part behaves with direct current: which way the current takes through it, and what the multimeter says about it.
// One entry per kind of part; a kind without an entry lets no current through and gets no reading.
import type { CircuitDocument, CircuitPartInstance, ElectricalModelKind } from '../../../types';
import { getDiscretePartDef } from '../parts-registry';

/** The way of the current through a part, from one net to another. */
export interface CurrentPath {
  readonly from: string;
  readonly to: string;
  readonly ohm: number;
  /** What is lost before any current flows: the forward voltage of a diode. */
  readonly dropV: number;
  /** Conducts only from this voltage between two nets on: a diode between its own ends, a MOSFET between gate and source. */
  readonly opensAt?: { readonly plus: string; readonly minus: string; readonly volts: number };
}

export interface PartReading {
  readonly currentMa: number;
  /** Lit, switched on, pressed, or with a current through it. */
  readonly active: boolean;
  readonly summary: string;
}

/** A part with everything its model asks for. */
interface PartInUse {
  /** The net of a pin, empty when the pin is open. */
  readonly net: (pinId: string) => string;
  readonly param: (key: string, fallback: number) => number;
  readonly isPressed: boolean;
}

interface Measured extends PartInUse {
  /** Voltage between two pins; an open pin counts as 0 V. */
  readonly volts: (plusPin: string, minusPin: string) => number;
  readonly currentMa: number;
}

interface PartModel {
  /** The pins the model knows. A part that has other ones, like an RGB LED, is none of its kind. */
  readonly pins: ReadonlyArray<string>;
  /** `null` while no current can flow, whatever the voltage: a button nobody presses. */
  readonly path: (part: PartInUse) => CurrentPath | null;
  readonly read?: (part: Measured) => Pick<PartReading, 'active' | 'summary'>;
}

/** Contacts and wires, never quite without resistance. */
const CONTACT_OHM = 0.1;
/** What a diode adds to its forward voltage per ampere. */
const DIODE_OHM = 12;
/** Below this current a part counts as off. */
const MIN_CURRENT_MA = 0.05;
const OFF = { active: false, summary: 'OFF' };

const contact = (from: string, to: string): CurrentPath => ({ from, to, ohm: CONTACT_OHM, dropV: 0 });

function diodePath({ net, param }: PartInUse, fallbackV: number): CurrentPath {
  const [from, to] = [net('A'), net('K')];
  const dropV = param('forwardVoltageV', fallbackV);
  return { from, to, ohm: DIODE_OHM, dropV, opensAt: { plus: from, minus: to, volts: dropV } };
}

const [LED_V, DIODE_V, GATE_V] = [2.0, 0.7, 1.8];

const MODELS: Partial<Record<ElectricalModelKind, PartModel>> = {
  resistor: {
    pins: ['1', '2'],
    path: ({ net, param }) => ({ from: net('1'), to: net('2'), ohm: Math.max(1, param('resistanceOhm', 10_000)), dropV: 0 }),
    read: ({ currentMa, param }) => ({
      active: currentMa > MIN_CURRENT_MA,
      summary: `${((currentMa / 1000) * Math.max(1, param('resistanceOhm', 10_000))).toFixed(2)} V · ${currentMa.toFixed(1)} mA`
    })
  },
  led: {
    pins: ['A', 'K'],
    path: (part) => diodePath(part, LED_V),
    read: ({ currentMa }) => (currentMa > MIN_CURRENT_MA ? { active: true, summary: `LIT (${currentMa.toFixed(1)} mA)` } : OFF)
  },
  diode: {
    pins: ['A', 'K'],
    path: (part) => diodePath(part, DIODE_V),
    read: ({ currentMa, volts }) => (currentMa > MIN_CURRENT_MA ? { active: true, summary: `ON (${volts('A', 'K').toFixed(2)} V)` } : OFF)
  },
  nmos: {
    pins: ['G', 'D', 'S'],
    path: ({ net, param }) => ({
      from: net('D'),
      to: net('S'),
      ohm: Math.max(0.01, param('rdsOnOhm', 0.05)),
      dropV: 0,
      opensAt: { plus: net('G'), minus: net('S'), volts: param('vgsThV', GATE_V) }
    }),
    read: ({ volts, param }) => {
      const active = volts('G', 'S') >= param('vgsThV', GATE_V);
      return { active, summary: `${active ? 'ON' : 'OFF'} (Vgs=${volts('G', 'S').toFixed(1)}V)` };
    }
  },
  'switch-momentary': {
    pins: ['1', '2'],
    path: ({ net, isPressed }) => (isPressed ? contact(net('1'), net('2')) : null),
    read: ({ isPressed }) => ({ active: isPressed, summary: isPressed ? 'PRESSED' : 'OPEN' })
  },
  // In a lead: a switch counts as on when only one of its two sides is wired
  'switch-spdt': { pins: ['1', '2', '3'], path: ({ net }) => (Boolean(net('1')) !== Boolean(net('3')) ? contact(net('2'), net('1') || net('3')) : null) },
  fuse: { pins: ['1', '2'], path: ({ net }) => contact(net('1'), net('2')) }
};

/** A part of the circuit the multimeter can calculate with. */
export interface MeterPart {
  readonly id: string;
  /** `null` while nothing can flow, also because a wire is missing. */
  readonly path: CurrentPath | null;
  readonly read: (voltageOf: (netId: string) => number, currentMa: number) => PartReading | null;
}

const isComplete = ({ from, to, opensAt }: CurrentPath): boolean => Boolean(from && to && from !== to && (!opensAt || (opensAt.plus && opensAt.minus)));

function toMeterPart(part: CircuitPartInstance, model: PartModel, defaults: CircuitPartInstance['params'], isPressed: boolean): MeterPart {
  const net = (pinId: string): string => part.pinNets[pinId] ?? '';
  const param = (key: string, fallback: number): number => {
    const value = Number(part.params[key] ?? defaults[key] ?? fallback);
    return Number.isFinite(value) ? value : fallback;
  };
  const inUse: PartInUse = { net, param, isPressed };
  const path = model.path(inUse);
  return {
    id: part.id,
    path: path && isComplete(path) ? path : null,
    read: (voltageOf, currentMa) => {
      const at = (pinId: string): number => (net(pinId) ? voltageOf(net(pinId)) : 0);
      const reading = model.read?.({ ...inUse, currentMa, volts: (plus, minus) => at(plus) - at(minus) });
      return reading ? { ...reading, currentMa: Number(currentMa.toFixed(2)) } : null;
    }
  };
}

/** The parts of the circuit that have a model, as their definition describes them: the package on the Shield does not matter. */
export function listMeterParts(circuit: CircuitDocument, pressed: ReadonlySet<string>): MeterPart[] {
  return circuit.parts.flatMap((part) => {
    const def = getDiscretePartDef(part.partDefId, circuit.customParts);
    const model = def && MODELS[def.modelKind];
    const pinIds = def?.pins.map((p) => p.id) ?? [];
    return model?.pins.every((id) => pinIds.includes(id)) ? [toMeterPart(part, model, def?.defaultParams ?? {}, pressed.has(part.id))] : [];
  });
}
