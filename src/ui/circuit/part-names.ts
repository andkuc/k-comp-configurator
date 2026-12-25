// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Names of circuit parts and their fields for the user: translated where the part has a key, its own text otherwise
import { t } from '../../i18n/index';
import type { DiscretePartDef } from '../../types';

export function partName(def: Pick<DiscretePartDef, 'name' | 'nameKey'>): string {
  return def.nameKey ? t(def.nameKey) : def.name;
}

export function fieldLabel(item: { readonly label: string; readonly labelKey?: string }): string {
  return item.labelKey ? t(item.labelKey) : item.label;
}
