// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a part computes from its parameters: pins, footprint, value label. One entry per part, everything else is data (100% DOM-Free)
import type { DiscretePartPinDef } from '../../types';
import { cellPackLabel, FUSE_PART_ID, getFuseModel, readAdapterParams, readBatteryParams } from '../power';
import { HOLDER_KEYS, readHolderEntries, resolveBatteryHolder } from '../shield/battery-holder';
import { fuseFootprintId, xhFootprintId } from '../shield/footprints-power';
import { batteryPackageId } from '../shield/holder-footprint';
import { RELAY_DPDT_PINS, RELAY_SPDT_PINS } from './parts-data';
import { isInCable, LOAD_CURRENT, loadMaOf, XH_PIN_COUNTS } from './power-parts';
import { formatCapacitanceLabel, formatInductanceLabel, formatResistanceOhm } from './resistor-color';

export type PartParams = Readonly<Record<string, number | string | boolean>>;

export interface NormalizedPart {
  /** Checked and derived parameters; they are written over the ones of the part. */
  readonly set: PartParams;
  /** Parameters that say nothing (emptied, unreadable). They are taken out, so the part stores only what was entered. */
  readonly drop?: ReadonlyArray<string>;
  readonly valueLabel: string;
}

/** Everything a part derives from its parameters. A part without an entry is described by its data alone. */
export interface PartTraits {
  readonly pins?: (params: PartParams) => ReadonlyArray<DiscretePartPinDef>;
  /** Footprint that follows from the parameters; it wins over the one the user chose. `undefined`: they do not give one. */
  readonly packageId?: (params: PartParams) => string | undefined;
  /** For a part that normally lies beside the board: these parameters put it on the Shield. */
  readonly onShield?: (params: PartParams) => boolean;
  /** For a part that normally sits on the Shield: these parameters put it beside the board, into the cable. */
  readonly besideBoard?: (params: PartParams) => boolean;
  /** Footprint as long as the user has chosen none; `undefined` takes the default of the part. */
  readonly defaultPackageId?: (params: PartParams) => string | undefined;
  readonly normalize?: (params: PartParams) => NormalizedPart;
}

const LED_VF_TABLE: Readonly<Record<string, number>> = {
  red: 2.0,
  yellow: 2.1,
  green: 2.1,
  blue: 3.0,
  white: 3.1
};

/** `value` if it is one of the choices, otherwise the first of them. */
function oneOf<T extends string>(value: unknown, first: T, ...others: ReadonlyArray<T>): T {
  return others.find((o) => o === String(value)) ?? first;
}

function numberedPins(count: number): ReadonlyArray<DiscretePartPinDef> {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: `Pin ${i + 1}`, electricalRole: 'io' as const }));
}

/** A missing or useless count (0, text) becomes `fallback`, everything else is kept within the range. */
function pinCountIn(params: PartParams, min: number, max: number, fallback: number): number {
  return Math.max(min, Math.min(max, Number(params.pinCount ?? fallback) || fallback));
}

const headerPins = (p: PartParams): number => pinCountIn(p, 2, 10, 4);
const terminalPins = (p: PartParams): number => pinCountIn(p, 2, 6, 2);
const xhPins = (p: PartParams) => XH_PIN_COUNTS.find((n) => n === Number(p.pinCount)) ?? 2;

function dipPins(params: PartParams): number {
  const raw = Number(params.pinCount ?? 8) || 8;
  return raw >= 16 ? 16 : raw >= 14 ? 14 : 8;
}

const headerGender = (p: PartParams): 'male' | 'female' => oneOf(p.gender, 'male', 'female');
const headerOrientation = (p: PartParams): 'vertical' | 'horizontal' => oneOf(p.orientation, 'vertical', 'horizontal');
const switchType = (p: PartParams): 'slide' | 'toggle' => oneOf(p.switchType, 'slide', 'toggle');
const rgbCommon = (p: PartParams): 'cathode' | 'anode' => oneOf(p.commonType, 'cathode', 'anode');
const relayModel = (p: PartParams): string => String(p.relayModel || 'srd05v');

function rgbLedPins(params: PartParams): ReadonlyArray<DiscretePartPinDef> {
  const isAnode = rgbCommon(params) === 'anode';
  const color = isAnode ? 'cathode' : 'anode';
  return [
    { id: 'R', name: 'Red (R)', electricalRole: color },
    { id: 'COM', name: isAnode ? 'Common (+)' : 'Common (−)', electricalRole: isAnode ? 'anode' : 'cathode' },
    { id: 'G', name: 'Green (G)', electricalRole: color },
    { id: 'B', name: 'Blue (B)', electricalRole: color }
  ];
}

const RELAYS: Readonly<Record<string, { readonly packageId: string; readonly label: string }>> = {
  hk4100f: { packageId: 'Relay_SPDT_HK4100F', label: 'HK4100F' },
  finder4052: { packageId: 'Relay_DPDT_Finder4052', label: 'Finder 40.52' }
};
const DEFAULT_RELAY = { packageId: 'Relay_SPDT_SRD05V', label: 'SRD-05V' };
const relayOf = (p: PartParams): typeof DEFAULT_RELAY =>
  Object.hasOwn(RELAYS, relayModel(p)) ? RELAYS[relayModel(p)] : DEFAULT_RELAY;

/** Parts that are only told apart by the name of their model. */
function modelTraits(key: string, fallback: string, derive: (model: string) => PartParams = () => ({})): Required<Pick<PartTraits, 'normalize'>> {
  return {
    normalize: (p) => {
      const model = String(p[key] || fallback);
      return { set: { [key]: model, ...derive(model) }, valueLabel: model };
    }
  };
}

/** Parts that may hang in the cable of a source. `place` is stored only then, so every other part keeps its parameters. */
function leadPart(traits: PartTraits & Required<Pick<PartTraits, 'normalize'>>): PartTraits {
  return {
    ...traits,
    besideBoard: isInCable,
    normalize: (p) => (isInCable(p) ? traits.normalize(p) : { ...traits.normalize(p), drop: ['place'] })
  };
}

/** Connectors a motor or a lamp can hang on. Its current is stored only when there is one, so every other connector keeps its parameters. */
function loadPart(traits: PartTraits & Required<Pick<PartTraits, 'normalize'>>): PartTraits {
  return {
    ...traits,
    normalize: (p) => {
      const { set, valueLabel } = traits.normalize(p);
      const loadMa = loadMaOf({ params: p });
      return loadMa ? { set: { ...set, [LOAD_CURRENT.key]: loadMa }, valueLabel } : { set, drop: [LOAD_CURRENT.key], valueLabel };
    }
  };
}

export const PART_TRAITS: Readonly<Record<string, PartTraits>> = {
  resistor: {
    normalize: (p) => {
      const resistanceOhm = Math.max(1, Number(p.resistanceOhm ?? 330));
      const tolerancePct = Number(p.tolerancePct ?? 1) || 1;
      return { set: { resistanceOhm, tolerancePct }, valueLabel: `${formatResistanceOhm(resistanceOhm)} ${tolerancePct}%` };
    }
  },
  potentiometer: {
    normalize: (p) => {
      const resistanceOhm = Math.max(100, Number(p.resistanceOhm ?? 10000));
      return { set: { resistanceOhm }, valueLabel: formatResistanceOhm(resistanceOhm) };
    }
  },
  'capacitor-ceramic': {
    normalize: (p) => {
      const capacitanceNf = Math.max(0.01, Number(p.capacitanceNf ?? 100));
      return { set: { capacitanceNf, capacitanceF: capacitanceNf * 1e-9 }, valueLabel: formatCapacitanceLabel(capacitanceNf) };
    }
  },
  'capacitor-electrolytic': {
    normalize: (p) => {
      const capacitanceUf = Math.max(1, Number(p.capacitanceUf ?? 100));
      const capacitanceNf = capacitanceUf * 1000;
      return { set: { capacitanceUf, capacitanceNf, capacitanceF: capacitanceUf * 1e-6 }, valueLabel: formatCapacitanceLabel(capacitanceNf) };
    }
  },
  inductor: {
    normalize: (p) => {
      const inductanceUh = Math.max(0.1, Number(p.inductanceUh ?? 100));
      return { set: { inductanceUh }, valueLabel: formatInductanceLabel(inductanceUh) };
    }
  },
  led: {
    normalize: (p) => {
      const color = String(p.color || 'green').toLowerCase();
      return { set: { color, forwardVoltageV: LED_VF_TABLE[color] ?? 2.1 }, valueLabel: `LED ${color}` };
    }
  },
  'rgb-led': {
    pins: rgbLedPins,
    normalize: (p) => {
      const commonType = rgbCommon(p);
      return { set: { commonType }, valueLabel: commonType === 'anode' ? 'RGB (CA)' : 'RGB (CC)' };
    }
  },
  diode: leadPart(modelTraits('diodeType', '1N5819', (m) => ({ forwardVoltageV: m === '1N5819' ? 0.35 : 0.7 }))),
  [FUSE_PART_ID]: leadPart({
    packageId: (p) => fuseFootprintId(getFuseModel(p.fuseModel).id),
    normalize: (p) => {
      const { id, holdMa } = getFuseModel(p.fuseModel);
      return { set: { fuseModel: id }, valueLabel: `PPTC ${holdMa / 1000} A` };
    }
  }),
  npn: modelTraits('model', 'BC547'),
  pnp: modelTraits('model', 'BC557'),
  nmos: {
    ...modelTraits('model', 'IRLZ44N', (m) => ({ rdsOnOhm: m === '2N7000' ? 1.8 : 0.025 })),
    defaultPackageId: (p) => (p.model === '2N7000' ? 'Transistor_TO92' : undefined)
  },
  lm78xx: modelTraits('regModel', 'LM7805'),
  switch: leadPart({
    packageId: (p) => (switchType(p) === 'toggle' ? 'SW_Toggle_SPDT_RM4.7' : 'SW_Slide_SPDT_RM2.54'),
    normalize: (p) => ({ set: { switchType: switchType(p) }, valueLabel: switchType(p) === 'toggle' ? 'Toggle SPDT' : 'Slide SPDT' })
  }),
  buzzer: {
    normalize: (p) => {
      const buzzerType = oneOf(p.buzzerType, 'passive', 'active');
      return { set: { buzzerType }, valueLabel: buzzerType === 'active' ? 'Buzzer 5V' : 'Piezo' };
    }
  },
  relay: {
    pins: (p) => (relayModel(p) === 'finder4052' ? RELAY_DPDT_PINS : RELAY_SPDT_PINS),
    packageId: (p) => relayOf(p).packageId,
    normalize: (p) => ({ set: { relayModel: relayModel(p) }, valueLabel: relayOf(p).label })
  },
  'dip-ic': {
    pins: (p) => numberedPins(dipPins(p)),
    packageId: (p) => `DIP_${dipPins(p)}_W7.62mm`,
    normalize: (p) => ({ set: { pinCount: dipPins(p) }, valueLabel: `DIP-${dipPins(p)}` })
  },
  'pin-header': loadPart({
    pins: (p) => numberedPins(headerPins(p)),
    packageId: (p) =>
      `${headerGender(p) === 'female' ? 'PinSocket' : 'PinHeader'}_1x${headerPins(p)}_P2.54mm_${headerOrientation(p) === 'horizontal' ? 'Horizontal' : 'Vertical'}`,
    normalize: (p) => {
      const set = { pinCount: headerPins(p), gender: headerGender(p), orientation: headerOrientation(p) };
      const kind = set.gender === 'female' ? 'Socket' : 'Header';
      return { set, valueLabel: `${kind} 1×${set.pinCount}${set.orientation === 'horizontal' ? ' 90°' : ''}` };
    }
  }),
  terminal: loadPart({
    pins: (p) => numberedPins(terminalPins(p)),
    packageId: (p) => `Terminal_5.08mm_${terminalPins(p)}P`,
    normalize: (p) => ({ set: { pinCount: terminalPins(p) }, valueLabel: `Term ${terminalPins(p)}P` })
  }),
  'jst-xh': loadPart({
    pins: (p) => numberedPins(xhPins(p)),
    packageId: (p) => xhFootprintId(xhPins(p)),
    normalize: (p) => ({ set: { pinCount: xhPins(p) }, valueLabel: `XH ${xhPins(p)}P` })
  }),
  battery: {
    packageId: batteryPackageId,
    onShield: (p) => resolveBatteryHolder(p).mount !== 'beside',
    normalize: (p) => {
      const battery = readBatteryParams(p);
      const holder = readHolderEntries(p);
      return {
        set: { ...battery, ...holder },
        drop: HOLDER_KEYS.filter((key) => holder[key] === undefined),
        valueLabel: cellPackLabel({ size: battery.cellType, chemistry: battery.chemistry }, battery.cells)
      };
    }
  },
  'dc-adapter': {
    normalize: (p) => {
      const adapter = readAdapterParams(p);
      return { set: { ...adapter }, valueLabel: `${adapter.volts} V DC` };
    }
  }
};

export function getPartTraits(partDefId: string): PartTraits {
  return Object.hasOwn(PART_TRAITS, partDefId) ? PART_TRAITS[partDefId] : {};
}
