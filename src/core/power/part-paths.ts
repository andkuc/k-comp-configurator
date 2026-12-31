// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which ways direct current can take through a part, and what it meets there: one entry per kind of part (100% DOM-Free)
import type { CircuitDocument, CircuitPartInstance, ElectricalModelKind } from '../../types';
import type { CurrentPath } from './network';

/** The wires and the values of a part. */
export interface WiredPart {
  /** The net of a pin, empty when the pin is open. */
  readonly net: (pinId: string) => string;
  readonly param: (key: string, fallback: number) => number;
}

/** Parts whose name says more than their kind. All others are called like their kind. */
const OTHER_KINDS: Readonly<Record<string, ElectricalModelKind>> = {
  'capacitor-ceramic': 'capacitor',
  'capacitor-electrolytic': 'capacitor',
  'rgb-led': 'led',
  button: 'switch-momentary',
  switch: 'switch-spdt',
  lm324: 'opamp',
  lm78xx: 'regulator',
  lm317: 'regulator',
  'dip-ic': 'ic-generic',
  'pin-header': 'connector',
  terminal: 'connector',
  'jst-xh': 'connector',
  'dc-jack': 'connector',
  battery: 'source',
  'dc-adapter': 'source'
};

/** The kind of a part, also of one the project brings along itself. The library with all its data is loaded only for the circuit editor. */
export function kindOfPart({ customParts }: Pick<CircuitDocument, 'customParts'>, partDefId: string): string {
  return customParts?.find(({ id }) => id === partDefId)?.modelKind ?? OTHER_KINDS[partDefId] ?? partDefId;
}

/** Contacts and wires, never quite without resistance. */
const CONTACT_OHM = 0.1;
/** What a diode adds to its forward voltage per ampere. */
const DIODE_OHM = 12;
const [LED_V, DIODE_V, GATE_V] = [2.0, 0.7, 1.8];

const contact = (from: string, to: string): CurrentPath => ({ from, to, ohm: CONTACT_OHM, dropV: 0 });

const diodePath = ({ net, param }: WiredPart, fallbackV: number): CurrentPath =>
  ({ from: net('A'), to: net('K'), ohm: DIODE_OHM, dropV: param('forwardVoltageV', fallbackV), oneWay: true });

export const resistanceOf = ({ param }: WiredPart): number => Math.max(1, param('resistanceOhm', 10_000));

export const gateVoltageOf = ({ param }: WiredPart): number => param('vgsThV', GATE_V);

/** A source pushes the current from minus to plus. */
export const sourcePath = ({ net }: WiredPart, volts: number): CurrentPath => ({ ...contact(net('-'), net('+')), dropV: -volts });

/** By kind: every way through the part. Those of a button or a switch are there only while the contact is closed. */
const PART_PATHS: Partial<Record<string, (part: WiredPart) => CurrentPath[]>> = {
  resistor: (part) => [{ from: part.net('1'), to: part.net('2'), ohm: resistanceOf(part), dropV: 0 }],
  led: (part) => [diodePath(part, LED_V)],
  diode: (part) => [diodePath(part, DIODE_V)],
  nmos: (part) => [{
    from: part.net('D'),
    to: part.net('S'),
    ohm: Math.max(0.01, part.param('rdsOnOhm', 0.05)),
    dropV: 0,
    gate: { plus: part.net('G'), minus: part.net('S'), volts: gateVoltageOf(part) }
  }],
  'switch-momentary': ({ net }) => [contact(net('1'), net('2'))],
  'switch-spdt': ({ net }) => [contact(net('2'), net('1')), contact(net('2'), net('3'))],
  fuse: ({ net }) => [contact(net('1'), net('2'))]
} satisfies Partial<Record<ElectricalModelKind, (part: WiredPart) => CurrentPath[]>>;

export const pathsThrough = (kind: string, part: WiredPart): ReadonlyArray<CurrentPath> => PART_PATHS[kind]?.(part) ?? [];

/** True when both ends are wired, and to different nets. */
export const isWired = ({ from, to, gate }: CurrentPath): boolean => Boolean(from && to && from !== to && (!gate || (gate.plus && gate.minus)));

/** The part with its own values, `defaults` where one is missing. */
export function wiredPart({ pinNets, params }: CircuitPartInstance, defaults: CircuitPartInstance['params'] = {}): WiredPart {
  return {
    net: (pinId) => pinNets[pinId] ?? '',
    param: (key, fallback) => {
      const value = Number(params[key] ?? defaults[key] ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    }
  };
}
