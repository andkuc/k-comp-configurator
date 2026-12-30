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

export function getDiscretePartDef(
  partDefId: string,
  customParts?: ReadonlyArray<DiscretePartDef>
): DiscretePartDef | undefined {
  if (customParts) {
    const custom = customParts.find((p) => p.id === partDefId);
    if (custom) return custom;
  }
  return CORE_PART_MAP.get(partDefId);
}

/** Lies beside the board and is left out when the circuit goes to the Shield: batteries unless they are mounted there, adapters, and parts in the cable. */
export function isOffBoardPart(
  part: Pick<CircuitPartInstance, 'partDefId' | 'params'>,
  customParts?: ReadonlyArray<DiscretePartDef>
): boolean {
  const def = getDiscretePartDef(part.partDefId, customParts);
  if (!def) return false;
  const traits = getPartTraits(def.id);
  return def.offBoard ? !traits.onShield?.(part.params) : Boolean(traits.besideBoard?.(part.params));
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

/** The pins of a part with the values it has. Only at these it can have a wire; a part nobody knows has none. */
export function pinIdsOf(
  { partDefId, params }: Pick<CircuitPartInstance, 'partDefId' | 'params'>,
  customParts?: ReadonlyArray<DiscretePartDef>
): ReadonlySet<string> {
  const def = getDiscretePartDef(partDefId, customParts);
  return new Set(def ? resolvePartPins(def, params).map((pin) => pin.id) : []);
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
  const def = getDiscretePartDef(part.partDefId, customParts);
  const traits = getPartTraits(part.partDefId);

  // Parametric parts derive their canonical footprint directly from electrical parameters
  const derived = traits.packageId?.(part.params);
  if (derived) return derived;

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
  const drop = new Set(normalized.drop);
  const kept = Object.fromEntries(Object.entries({ ...params, ...normalized.set }).filter(([key]) => !drop.has(key)));
  return { params: kept, valueLabel: normalized.valueLabel };
}
