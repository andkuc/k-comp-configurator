// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which pins of a module need a wire and which may stay open (100% DOM-Free, no state)
import type { ActiveComponentInstance, ComponentPinSpec } from '../types';

const NOT_REQUIRED = new Set<ComponentPinSpec['tier']>(['optional', 'config', 'unused', 'supply']);

export function isOptionalPin(pinSpec: ComponentPinSpec | null | undefined): boolean {
  return Boolean(pinSpec && NOT_REQUIRED.has(pinSpec.tier));
}

export function isRequiredPin(pinSpec: ComponentPinSpec | null | undefined): boolean {
  return Boolean(pinSpec && !isOptionalPin(pinSpec));
}

/** True when a pin that needs a wire has none: neither to a board pin nor to a net of the circuit. */
export function isPinOpen(inst: Pick<ActiveComponentInstance, 'pinMap' | 'supplyNets'>, pinSpec: ComponentPinSpec): boolean {
  return Boolean(pinSpec.selectable && isRequiredPin(pinSpec) && !inst.pinMap[pinSpec.id] && !inst.supplyNets?.[pinSpec.id]);
}
