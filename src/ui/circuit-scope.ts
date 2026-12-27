// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How much of the circuit UI a project and a skill level get. Small and without the loader, so every panel can ask.
import { getActiveBoard } from '../boards';
import { findMonitorDivider, isShieldConnector, isSourcePart } from '../core/power';
import { settingsStore } from '../store/settings';
import type { CircuitDocument, CircuitPartInstance } from '../types';
import type { CircuitUiScope } from './circuit-slots';

/** Parts of a battery lead: a circuit made only of these and a source needs nothing but the short power list. */
const LEAD_PARTS: ReadonlySet<string> = new Set(['switch', 'fuse', 'diode']);

/** Source, lead, connector and the divider that measures the battery: all of it can be made with the supply card alone. */
function isSupplyOnly(circuit: CircuitDocument): boolean {
  const sources = circuit.parts.filter(isSourcePart);
  const isSupplyPart = (p: CircuitPartInstance): boolean => isSourcePart(p) || LEAD_PARTS.has(p.partDefId) || isShieldConnector(p.partDefId);
  if (sources.length === 0) return false;
  if (circuit.parts.every(isSupplyPart)) return true;
  const divider = new Set(sources.flatMap((s) => findMonitorDivider(getActiveBoard(), circuit, s)?.partIds ?? []));
  return circuit.parts.every((p) => isSupplyPart(p) || divider.has(p.id));
}

/**
 * `discreteCircuits` (Professional) opens all of it, `powerSources` (from Intermediate on) only the supply. A project
 * that already contains circuit parts shows them in every level.
 */
export function circuitScopeOf(circuit: CircuitDocument | null | undefined): CircuitUiScope {
  if (settingsStore.getFeature('discreteCircuits')) return 'full';
  if (circuit?.parts.length) return isSupplyOnly(circuit) ? 'power' : 'full';
  return settingsStore.getFeature('powerSources') ? 'power' : 'off';
}

/** Whether batteries are offered at all. */
export const offersSupply = (circuit: CircuitDocument | null | undefined): boolean => circuitScopeOf(circuit) !== 'off';
