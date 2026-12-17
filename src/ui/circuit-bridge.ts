// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Overhead Lazy Loader Bridge for Opt-In Hardware Discrete Circuit UI (0 KB Loaded When Disabled)
import { state } from '../core/state';
import { settingsStore, type DerivedWorkspace } from '../store';
import { $ } from './dom-utils';

export interface LazyCircuitUiController {
  sync(derived: DerivedWorkspace): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

let cachedCtrl: LazyCircuitUiController | null = null;
let loadingPromise: Promise<LazyCircuitUiController> | null = null;
let latestDerived: DerivedWorkspace | null = null;

/**
 * Discrete Circuit UI is opt-in (enabled by default in Professional preset via `discreteCircuits`)
 * or auto-activated when opening a project that already contains discrete circuit parts.
 */
export function isDiscreteCircuitUiEnabled(): boolean {
  if (settingsStore.getFeature('discreteCircuits')) return true;
  return Boolean(state.circuit && state.circuit.parts.length > 0);
}

function hideAllSlotsImmediately(): void {
  const ids = [
    '#catalogSourceSwitch',
    '#circuitCatalogPanel',
    '#hwStageModeSwitch',
    '#hwSchematicOverlay',
    '#circuitWireBanner',
    '#circuitInspectorSlot'
  ];
  for (const id of ids) {
    const el = $(id) as HTMLElement | null;
    if (el) el.classList.add('hidden');
  }
  const modBody = $('#modulesCatalogBody') as HTMLElement | null;
  if (modBody) modBody.classList.remove('hidden');
  const cw = $('#circuitWiresLayer') as SVGElement | null;
  if (cw) cw.innerHTML = '';
  const cl = $('#circuitLayer') as SVGElement | null;
  if (cl) cl.innerHTML = '';
}

export function syncHardwareCircuitUi(derived: DerivedWorkspace): Promise<void> {
  latestDerived = derived;
  if (!isDiscreteCircuitUiEnabled()) {
    if (cachedCtrl) cachedCtrl.setDisabled();
    else hideAllSlotsImmediately();
    return Promise.resolve();
  }
  if (cachedCtrl) {
    cachedCtrl.sync(derived);
    return Promise.resolve();
  }
  if (!loadingPromise) {
    loadingPromise = import('./circuit/index')
      .then((mod) => {
        cachedCtrl = mod.createHardwareCircuitController();
        if (latestDerived && isDiscreteCircuitUiEnabled()) {
          cachedCtrl.sync(latestDerived);
        }
        return cachedCtrl;
      })
      .finally(() => {
        loadingPromise = null;
      });
  }
  return loadingPromise.then(() => undefined);
}

export function notifyHardwareCircuitLocaleChange(): void {
  if (cachedCtrl && isDiscreteCircuitUiEnabled()) {
    cachedCtrl.onLocaleChange();
  }
}
