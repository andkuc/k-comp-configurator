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
  readonly text: (key: string) => string;
}

export interface PartPath extends CurrentPath {
  /**
   * A contact: closed in one of the two positions of its part and open in the other. 0 is a button nobody presses, a relay at rest,
   * a transistor that is off, a slide switch or the wiper of a potentiometer at its first end. All contacts of a part move together.
   */
  readonly closedIn?: 0 | 1;
}

/** A way through a part of the circuit, or one that belongs to no part: a diode on the board, or a supply nobody drew. */
export interface Passage extends PartPath {
  readonly part?: CircuitPartInstance;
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

const GND = 'NET_GND';
/** Contacts and wires, never quite without resistance. */
const CONTACT_OHM = 0.1;
/** What a diode adds to its forward voltage per ampere. */
const DIODE_OHM = 12;
/** Coils and buzzers: what matters is that they let the voltage through. */
const COIL_OHM = 100;
const [LED_V, DIODE_V, GATE_V] = [2.0, 0.7, 1.8];

/** The contacts of a slide switch, and the position in which each is closed. */
export const SLIDE_CONTACTS = [['2', '1', 0], ['2', '3', 1]] as const;
/** The same for a relay with one or two contacts. */
export const RELAY_CONTACTS = [['COM', 'NO', 1], ['COM', 'NC', 0], ['COM1', 'NO1', 1], ['COM1', 'NC1', 0], ['COM2', 'NO2', 1], ['COM2', 'NC2', 0]] as const;

export const contactPath = (from: string, to: string): CurrentPath => ({ from, to, ohm: CONTACT_OHM, dropV: 0 });
const switched = (from: string, to: string, closedIn: 0 | 1): PartPath => ({ ...contactPath(from, to), closedIn });
const coil = (from: string, to: string): CurrentPath => ({ from, to, ohm: COIL_OHM, dropV: 0 });
const diodePath = (from: string, to: string, dropV: number): CurrentPath => ({ from, to, ohm: DIODE_OHM, dropV, oneWay: true });

/** An LED with two wires, or three of them in one part with a common anode or cathode. */
function ledPaths({ net, param, text }: WiredPart): CurrentPath[] {
  const volts = param('forwardVoltageV', LED_V);
  const common = net('COM');
  if (!common) return [diodePath(net('A'), net('K'), volts)];
  return ['R', 'G', 'B'].map(net).map((color) => (text('commonType') === 'anode' ? diodePath(common, color, volts) : diodePath(color, common, volts)));
}

export const resistanceOf = ({ param }: WiredPart): number => Math.max(1, param('resistanceOhm', 10_000));

export const gateVoltageOf = ({ param }: WiredPart): number => param('vgsThV', GATE_V);

/** A source pushes the current from minus to plus. */
export const sourcePath = ({ net }: WiredPart, volts: number): CurrentPath => ({ ...contactPath(net('-'), net('+')), dropV: -volts });

/** A regulator, or a supply nobody drew: brings current from GND, and takes none back when the voltage at `net` is higher. */
export const feedPath = (netId: string, volts: number): CurrentPath => ({ ...contactPath(GND, netId), dropV: -volts, oneWay: true });

/** By kind: every way through the part. The multimeter knows only some of these kinds, see its `part-models.ts`. */
const PART_PATHS: Partial<Record<string, (part: WiredPart) => PartPath[]>> = {
  resistor: (part) => [{ from: part.net('1'), to: part.net('2'), ohm: resistanceOf(part), dropV: 0 }],
  // The wiper can stand at either end
  potentiometer: (part) => [
    { from: part.net('1'), to: part.net('3'), ohm: resistanceOf(part), dropV: 0 },
    switched(part.net('2'), part.net('1'), 0),
    switched(part.net('2'), part.net('3'), 1)
  ],
  inductor: ({ net }) => [contactPath(net('1'), net('2'))],
  led: ledPaths,
  diode: ({ net, param }) => [diodePath(net('A'), net('K'), param('forwardVoltageV', DIODE_V))],
  // The emitter of an NPN follows its base, so it never gets the voltage of the collector
  npn: ({ net }) => [diodePath(net('B'), net('E'), DIODE_V)],
  pnp: ({ net }) => [diodePath(net('E'), net('B'), DIODE_V), { ...switched(net('E'), net('C'), 1), oneWay: true }],
  nmos: (part) => [{
    from: part.net('D'),
    to: part.net('S'),
    ohm: Math.max(0.01, part.param('rdsOnOhm', 0.05)),
    dropV: 0,
    gate: { plus: part.net('G'), minus: part.net('S'), volts: gateVoltageOf(part) }
  }],
  'switch-momentary': ({ net }) => [switched(net('1'), net('2'), 1)],
  'switch-spdt': ({ net }) => SLIDE_CONTACTS.map(([a, b, closedIn]) => switched(net(a), net(b), closedIn)),
  fuse: ({ net }) => [contactPath(net('1'), net('2'))],
  buzzer: ({ net }) => [coil(net('1'), net('2'))],
  relay: ({ net }) => [coil(net('COIL1'), net('COIL2')), ...RELAY_CONTACTS.map(([a, b, closedIn]) => switched(net(a), net(b), closedIn))]
} satisfies Partial<Record<ElectricalModelKind, (part: WiredPart) => PartPath[]>>;

export const pathsThrough = (kind: string, part: WiredPart): ReadonlyArray<PartPath> => PART_PATHS[kind]?.(part) ?? [];

/** True for a battery, an adapter or a regulator: it adds voltage, everything else takes some away. */
export const isSource = ({ dropV }: CurrentPath): boolean => dropV < 0;

/** True when both ends are wired, and to different nets. */
export const isWired = ({ from, to, gate }: CurrentPath): boolean => Boolean(from && to && from !== to && (!gate || (gate.plus && gate.minus)));

/** The part with its own values, `defaults` where one is missing. */
export function wiredPart({ pinNets, params }: CircuitPartInstance, defaults: CircuitPartInstance['params'] = {}): WiredPart {
  return {
    net: (pinId) => pinNets[pinId] ?? '',
    param: (key, fallback) => {
      const value = Number(params[key] ?? defaults[key] ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    },
    text: (key) => String(params[key] ?? defaults[key] ?? '')
  };
}
