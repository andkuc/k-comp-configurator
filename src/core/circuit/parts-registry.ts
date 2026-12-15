// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Registry & Parametric Pin/Footprint Resolver for Standard Discrete Parts (100% DOM-Free)
import type {
  CircuitPartInstance,
  DiscretePartDef,
  DiscretePartPinDef,
  FootprintDef
} from '../../types';
import {
  CORE_DISCRETE_PARTS,
  DISCRETE_CATEGORY_ORDER,
  RELAY_DPDT_PINS,
  RELAY_SPDT_PINS
} from './parts-data';
import {
  formatCapacitanceLabel,
  formatInductanceLabel,
  formatResistanceOhm
} from './resistor-color';

export { CORE_DISCRETE_PARTS, DISCRETE_CATEGORY_ORDER };

const CORE_PART_MAP = new Map<string, DiscretePartDef>(CORE_DISCRETE_PARTS.map((p) => [p.id, p]));

const LEGACY_PART_ALIASES: Readonly<Record<string, string>> = {
  capacitor: 'capacitor-ceramic',
  'terminal-2p': 'terminal',
  TestPoint_1mm: 'testpoint'
};

const LED_VF_TABLE: Readonly<Record<string, number>> = {
  red: 2.0,
  yellow: 2.1,
  green: 2.1,
  blue: 3.0,
  white: 3.1
};

const FOOTPRINT_TO_PART_DEF: Readonly<Record<string, string>> = {
  'R_Axial_RM10.16': 'resistor',
  R_SMD_0805: 'resistor',
  'C_Disc_RM2.54': 'capacitor-ceramic',
  C_SMD_0805: 'capacitor-ceramic',
  'C_Elec_D5_RM2.0': 'capacitor-electrolytic',
  'L_Axial_RM10.16': 'inductor',
  'L_Radial_D6_RM2.54': 'inductor',
  'Pot_Trimmer_RM2.54': 'potentiometer',
  LED_D5mm: 'led',
  LED_D3mm: 'led',
  LED_SMD_0805: 'led',
  LED_RGB_5mm_4P: 'rgb-led',
  Diode_DO41: 'diode',
  Transistor_TO92: 'npn',
  MOSFET_TO220_Vert: 'nmos',
  SW_Tactile_6x6mm: 'button',
  'SW_Slide_SPDT_RM2.54': 'switch',
  'SW_Toggle_SPDT_RM4.7': 'switch',
  Buzzer_12mm: 'buzzer',
  Relay_SPDT_SRD05V: 'relay',
  Relay_SPDT_HK4100F: 'relay',
  Relay_DPDT_Finder4052: 'relay',
  TO220_Regulator_Vert: 'lm78xx',
  TestPoint_1mm: 'testpoint'
};

export function inferPartDefIdFromFootprint(footprintId: string): string {
  if (FOOTPRINT_TO_PART_DEF[footprintId]) return FOOTPRINT_TO_PART_DEF[footprintId];
  if (/^(?:PinHeader|PinSocket)_1x\d+/.test(footprintId)) return 'pin-header';
  if (/^Terminal_5\.08mm_\d+P$/.test(footprintId)) return 'terminal';
  if (/^DIP_\d+_W7\.62mm$/.test(footprintId)) return 'dip-ic';
  return footprintId;
}

export function listDiscretePartDefs(customParts?: ReadonlyArray<DiscretePartDef>): ReadonlyArray<DiscretePartDef> {
  if (!customParts || customParts.length === 0) return CORE_DISCRETE_PARTS;
  const byId = new Map<string, DiscretePartDef>(CORE_DISCRETE_PARTS.map((p) => [p.id, p]));
  for (const cp of customParts) byId.set(cp.id, cp);
  return Array.from(byId.values());
}

export function getDiscretePartDef(
  partDefId: string,
  customParts?: ReadonlyArray<DiscretePartDef>
): DiscretePartDef | undefined {
  if (customParts) {
    const custom = customParts.find((p) => p.id === partDefId);
    if (custom) return custom;
  }
  const canonicalId = LEGACY_PART_ALIASES[partDefId] || partDefId;
  return CORE_PART_MAP.get(canonicalId);
}

/**
 * Resolves the active logical pin list for a part instance (supporting parametric pin counts & relay variants).
 */
export function resolvePartPins(
  def: DiscretePartDef,
  params: Readonly<Record<string, number | string | boolean>> = def.defaultParams
): ReadonlyArray<DiscretePartPinDef> {
  if (def.id === 'pin-header') {
    const count = Math.max(2, Math.min(10, Number(params.pinCount ?? 4) || 4));
    return Array.from({ length: count }, (_, i) => ({
      id: String(i + 1),
      name: `Pin ${i + 1}`,
      electricalRole: 'io' as const
    }));
  }
  if (def.id === 'terminal') {
    const count = Math.max(2, Math.min(6, Number(params.pinCount ?? 2) || 2));
    return Array.from({ length: count }, (_, i) => ({
      id: String(i + 1),
      name: `Pin ${i + 1}`,
      electricalRole: 'io' as const
    }));
  }
  if (def.id === 'dip-ic') {
    const raw = Number(params.pinCount ?? 8) || 8;
    const count = raw >= 16 ? 16 : raw >= 14 ? 14 : 8;
    return Array.from({ length: count }, (_, i) => ({
      id: String(i + 1),
      name: `Pin ${i + 1}`,
      electricalRole: 'io' as const
    }));
  }
  if (def.id === 'relay') {
    return String(params.relayModel || 'srd05v') === 'finder4052' ? RELAY_DPDT_PINS : RELAY_SPDT_PINS;
  }
  if (def.id === 'rgb-led') {
    const isAnode = String(params.commonType || 'cathode') === 'anode';
    return [
      { id: 'R', name: 'Red (R)', electricalRole: isAnode ? 'cathode' : 'anode' },
      { id: 'COM', name: isAnode ? 'Common (+)' : 'Common (−)', electricalRole: isAnode ? 'anode' : 'cathode' },
      { id: 'G', name: 'Green (G)', electricalRole: isAnode ? 'cathode' : 'anode' },
      { id: 'B', name: 'Blue (B)', electricalRole: isAnode ? 'cathode' : 'anode' }
    ];
  }
  return def.pins;
}

/**
 * Resolves the active physical PCB footprint ID for a circuit part, respecting parametric parameters
 * (pinCount, gender, orientation, relayModel, switchType) as well as user THT/SMD overrides in Shield.
 */
export function resolvePartPackageId(
  part: Pick<CircuitPartInstance, 'partDefId' | 'preferredPackageId' | 'params'>,
  customParts?: ReadonlyArray<DiscretePartDef>,
  customFootprints?: ReadonlyArray<FootprintDef>
): string {
  const canonicalId = LEGACY_PART_ALIASES[part.partDefId] || part.partDefId;
  const def = getDiscretePartDef(canonicalId, customParts);

  // Parametric parts derive their canonical footprint directly from electrical parameters
  if (canonicalId === 'pin-header') {
    const count = Math.max(2, Math.min(10, Number(part.params.pinCount ?? 4) || 4));
    const prefix = String(part.params.gender || 'male') === 'female' ? 'PinSocket' : 'PinHeader';
    const orient = String(part.params.orientation || 'vertical') === 'horizontal' ? 'Horizontal' : 'Vertical';
    return `${prefix}_1x${count}_P2.54mm_${orient}`;
  }
  if (canonicalId === 'terminal') {
    const count = Math.max(2, Math.min(6, Number(part.params.pinCount ?? 2) || 2));
    return `Terminal_5.08mm_${count}P`;
  }
  if (canonicalId === 'dip-ic') {
    const raw = Number(part.params.pinCount ?? 8) || 8;
    const count = raw >= 16 ? 16 : raw >= 14 ? 14 : 8;
    return `DIP_${count}_W7.62mm`;
  }
  if (canonicalId === 'relay') {
    const m = String(part.params.relayModel || 'srd05v');
    if (m === 'hk4100f') return 'Relay_SPDT_HK4100F';
    if (m === 'finder4052') return 'Relay_DPDT_Finder4052';
    return 'Relay_SPDT_SRD05V';
  }
  if (canonicalId === 'switch') {
    return String(part.params.switchType || 'slide') === 'toggle' ? 'SW_Toggle_SPDT_RM4.7' : 'SW_Slide_SPDT_RM2.54';
  }

  if (part.preferredPackageId) {
    if (!def || def.supportedPackages.includes(part.preferredPackageId) || customFootprints?.some((f) => f.id === part.preferredPackageId)) {
      return part.preferredPackageId;
    }
  }
  if (canonicalId === 'nmos' && part.params.model === '2N7000') {
    return 'Transistor_TO92';
  }
  return def?.defaultPackageId || part.partDefId;
}

export function mapLogicalPinsToFootprintPads(
  partDef: DiscretePartDef | undefined,
  footprintId: string,
  pinNets: Readonly<Record<string, string>>
): Record<string, string> {
  const padMap = partDef?.pinPadMaps?.[footprintId];
  const out: Record<string, string> = {};
  for (const [pinId, netId] of Object.entries(pinNets)) {
    if (!netId) continue;
    const mappedPad = padMap?.[pinId] || pinId;
    out[mappedPad] = netId;
    if (footprintId === 'SW_Tactile_6x6mm') {
      if (mappedPad === '1') out['2'] = netId;
      else if (mappedPad === '3') out['4'] = netId;
    }
  }
  return out;
}

export function normalizePartParamsAndLabel(
  partDef: DiscretePartDef | undefined,
  rawParams: Readonly<Record<string, number | string | boolean>>
): { readonly params: Readonly<Record<string, number | string | boolean>>; readonly valueLabel: string } {
  const params: Record<string, number | string | boolean> = {
    ...(partDef?.defaultParams || {}),
    ...rawParams
  };

  if (!partDef) {
    return { params, valueLabel: String(params.valueLabel || '') };
  }

  if (partDef.id === 'resistor') {
    const ohms = Math.max(1, Number(params.resistanceOhm ?? 330));
    const tol = Number(params.tolerancePct ?? 1) || 1;
    params.resistanceOhm = ohms;
    params.tolerancePct = tol;
    return { params, valueLabel: `${formatResistanceOhm(ohms)} ${tol}%` };
  }
  if (partDef.id === 'potentiometer') {
    const ohms = Math.max(100, Number(params.resistanceOhm ?? 10000));
    params.resistanceOhm = ohms;
    return { params, valueLabel: formatResistanceOhm(ohms) };
  }
  if (partDef.id === 'capacitor-ceramic') {
    const nf = Math.max(0.01, Number(params.capacitanceNf ?? 100));
    params.capacitanceNf = nf;
    params.capacitanceF = nf * 1e-9;
    return { params, valueLabel: formatCapacitanceLabel(nf) };
  }
  if (partDef.id === 'capacitor-electrolytic') {
    const uf = Math.max(1, Number(params.capacitanceUf ?? 100));
    params.capacitanceUf = uf;
    params.capacitanceNf = uf * 1000;
    params.capacitanceF = uf * 1e-6;
    return { params, valueLabel: formatCapacitanceLabel(uf * 1000) };
  }
  if (partDef.id === 'inductor') {
    const uh = Math.max(0.1, Number(params.inductanceUh ?? 100));
    params.inductanceUh = uh;
    return { params, valueLabel: formatInductanceLabel(uh) };
  }
  if (partDef.id === 'led') {
    const color = String(params.color || 'green').toLowerCase();
    params.color = color;
    params.forwardVoltageV = LED_VF_TABLE[color] ?? 2.1;
    return { params, valueLabel: `LED ${color}` };
  }
  if (partDef.id === 'rgb-led') {
    const ct = String(params.commonType || 'cathode') === 'anode' ? 'anode' : 'cathode';
    params.commonType = ct;
    return { params, valueLabel: ct === 'anode' ? 'RGB (CA)' : 'RGB (CC)' };
  }
  if (partDef.id === 'diode') {
    const model = String(params.diodeType || '1N5819');
    params.diodeType = model;
    params.forwardVoltageV = model === '1N5819' ? 0.35 : 0.7;
    return { params, valueLabel: model };
  }
  if (partDef.id === 'npn' || partDef.id === 'pnp') {
    const model = String(params.model || (partDef.id === 'npn' ? 'BC547' : 'BC557'));
    params.model = model;
    return { params, valueLabel: model };
  }
  if (partDef.id === 'nmos') {
    const model = String(params.model || 'IRLZ44N');
    params.model = model;
    params.rdsOnOhm = model === '2N7000' ? 1.8 : 0.025;
    return { params, valueLabel: model };
  }
  if (partDef.id === 'switch') {
    const st = String(params.switchType || 'slide') === 'toggle' ? 'toggle' : 'slide';
    params.switchType = st;
    return { params, valueLabel: st === 'toggle' ? 'Toggle SPDT' : 'Slide SPDT' };
  }
  if (partDef.id === 'buzzer') {
    const bt = String(params.buzzerType || 'passive') === 'active' ? 'active' : 'passive';
    params.buzzerType = bt;
    return { params, valueLabel: bt === 'active' ? 'Buzzer 5V' : 'Piezo' };
  }
  if (partDef.id === 'relay') {
    const rm = String(params.relayModel || 'srd05v');
    params.relayModel = rm;
    const lbl = rm === 'hk4100f' ? 'HK4100F' : (rm === 'finder4052' ? 'Finder 40.52' : 'SRD-05V');
    return { params, valueLabel: lbl };
  }
  if (partDef.id === 'lm78xx') {
    const rm = String(params.regModel || 'LM7805');
    params.regModel = rm;
    return { params, valueLabel: rm };
  }
  if (partDef.id === 'dip-ic') {
    const raw = Number(params.pinCount ?? 8) || 8;
    const count = raw >= 16 ? 16 : raw >= 14 ? 14 : 8;
    params.pinCount = count;
    return { params, valueLabel: `DIP-${count}` };
  }
  if (partDef.id === 'pin-header') {
    const count = Math.max(2, Math.min(10, Number(params.pinCount ?? 4) || 4));
    const gender = String(params.gender || 'male') === 'female' ? 'female' : 'male';
    const orient = String(params.orientation || 'vertical') === 'horizontal' ? 'horizontal' : 'vertical';
    params.pinCount = count;
    params.gender = gender;
    params.orientation = orient;
    const kindLbl = gender === 'female' ? 'Socket' : 'Header';
    return { params, valueLabel: `${kindLbl} 1×${count}${orient === 'horizontal' ? ' 90°' : ''}` };
  }
  if (partDef.id === 'terminal') {
    const count = Math.max(2, Math.min(6, Number(params.pinCount ?? 2) || 2));
    params.pinCount = count;
    return { params, valueLabel: `Term ${count}P` };
  }
  return { params, valueLabel: partDef.defaultValueLabel };
}
