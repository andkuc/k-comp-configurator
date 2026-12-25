// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Registry & Parametric Pin/Footprint Resolver for Standard Discrete Parts (100% DOM-Free)
import type {
  CircuitPartInstance,
  DiscretePartDef,
  DiscretePartPinDef,
  FootprintDef
} from '../../types';
import { getPartTraits, type PartParams } from './part-traits';
import { CORE_DISCRETE_PARTS, DISCRETE_CATEGORY_ORDER } from './parts-data';

export { CORE_DISCRETE_PARTS, DISCRETE_CATEGORY_ORDER };

const CORE_PART_MAP = new Map<string, DiscretePartDef>(CORE_DISCRETE_PARTS.map((p) => [p.id, p]));

const LEGACY_PART_ALIASES: Readonly<Record<string, string>> = {
  capacitor: 'capacitor-ceramic',
  'terminal-2p': 'terminal',
  TestPoint_1mm: 'testpoint'
};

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
  params: PartParams = def.defaultParams
): ReadonlyArray<DiscretePartPinDef> {
  return getPartTraits(def.id).pins?.(params) ?? def.pins;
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
  const traits = getPartTraits(canonicalId);

  // Parametric parts derive their canonical footprint directly from electrical parameters
  if (traits.packageId) return traits.packageId(part.params);

  const chosen = part.preferredPackageId;
  if (chosen && (!def || def.supportedPackages.includes(chosen) || customFootprints?.some((f) => f.id === chosen))) {
    return chosen;
  }
  return traits.defaultPackageId?.(part.params) ?? (def?.defaultPackageId || part.partDefId);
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
  rawParams: PartParams
): { readonly params: PartParams; readonly valueLabel: string } {
  const params: PartParams = { ...(partDef?.defaultParams || {}), ...rawParams };
  if (!partDef) return { params, valueLabel: String(params.valueLabel || '') };
  const normalized = getPartTraits(partDef.id).normalize?.(params);
  if (!normalized) return { params, valueLabel: partDef.defaultValueLabel };
  return { params: { ...params, ...normalized.set }, valueLabel: normalized.valueLabel };
}
