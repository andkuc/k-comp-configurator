// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Overhead Lazy Loader Bridge for Opt-In Hardware Discrete Circuit UI (0 KB Loaded When Disabled)
import { getActiveBoard } from '../boards';
import { findMonitorDivider, isShieldConnector, isSourcePart } from '../core/power';
import { state } from '../core/state';
import { settingsStore, type DerivedWorkspace } from '../store';
import type { CircuitDocument, CircuitPartInstance } from '../types';
import { hideCircuitSlots, showCatalogSwitch, type CatalogSource, type CircuitUiScope } from './circuit-slots';
import { $ } from './dom-utils';

export interface LazyCircuitUiController {
  sync(derived: DerivedWorkspace, scope: CircuitUiScope): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

let cachedCtrl: LazyCircuitUiController | null = null;
let loadingPromise: Promise<LazyCircuitUiController> | null = null;
let latestDerived: DerivedWorkspace | null = null;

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
 * How much of the circuit UI is offered. `discreteCircuits` (Professional) opens all of it, `powerSources` (from
 * Intermediate on) only the supply. A project that already contains circuit parts shows them in every level.
 */
export function getCircuitUiScope(): CircuitUiScope {
  if (settingsStore.getFeature('discreteCircuits')) return 'full';
  if (state.circuit?.parts.length) return isSupplyOnly(state.circuit) ? 'power' : 'full';
  return settingsStore.getFeature('powerSources') ? 'power' : 'off';
}

export function isDiscreteCircuitUiEnabled(): boolean {
  return getCircuitUiScope() !== 'off';
}

function loadController(source: CatalogSource): Promise<void> {
  loadingPromise ??= import('./circuit/index')
    .then((mod) => {
      cachedCtrl = mod.createHardwareCircuitController(source);
      const scope = getCircuitUiScope();
      if (latestDerived && scope !== 'off') cachedCtrl.sync(latestDerived, scope);
      return cachedCtrl;
    })
    .finally(() => {
      loadingPromise = null;
    });
  return loadingPromise.then(() => undefined);
}

/** Shows only the switch above the parts list. The circuit code is loaded when somebody opens the second half. */
function offerPowerList(): void {
  hideCircuitSlots();
  showCatalogSwitch('modules', 'power');
  const btn = $('#catalogSourceSwitch [data-cat-src="circuit"]') as HTMLElement | null;
  if (!btn) return;
  btn.onclick = () => {
    btn.onclick = null;
    if (!cachedCtrl) void loadController('circuit');
  };
}

export function syncHardwareCircuitUi(derived: DerivedWorkspace): Promise<void> {
  latestDerived = derived;
  const scope = getCircuitUiScope();
  if (cachedCtrl) {
    if (scope === 'off') cachedCtrl.setDisabled();
    else cachedCtrl.sync(derived, scope);
    return Promise.resolve();
  }
  if (scope === 'off') {
    hideCircuitSlots();
    return Promise.resolve();
  }
  if (scope === 'power' && !state.circuit?.parts.length) {
    if (!loadingPromise) offerPowerList();
    return Promise.resolve();
  }
  return loadController('modules');
}

export function notifyHardwareCircuitLocaleChange(): void {
  if (cachedCtrl && isDiscreteCircuitUiEnabled()) {
    cachedCtrl.onLocaleChange();
  }
}
