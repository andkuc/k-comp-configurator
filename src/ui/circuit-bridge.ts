// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Overhead Lazy Loader Bridge for Opt-In Hardware Discrete Circuit UI (0 KB Loaded When Disabled)
import { getActiveBoard, getBoardGeometry } from '../boards';
import { GRID_SNAP } from '../core/constants';
import { computeSupplies, disconnectModuleFromSource, getCompDef, getDisplayLabel } from '../core/hardware';
import { getRotatedBoxBounds } from '../core/routing';
import { state } from '../core/state';
import { t } from '../i18n/index';
import { appBus, type DerivedWorkspace } from '../store';
import { editModule, setCircuit } from '../store/project';
import { circuitScopeOf } from './circuit-scope';
import { hideCircuitSlots, showCatalogSwitch, type CatalogSource, type CircuitUiScope } from './circuit-slots';
import { $ } from './dom-utils';
import { findCard } from './workbench/canvas-drawing';
import { getPlacedCardBounds, panToComponent } from './workbench/layout';

export interface LazyCircuitUiController {
  sync(derived: DerivedWorkspace, scope: CircuitUiScope): void;
  drawCanvas(): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

let cachedCtrl: LazyCircuitUiController | null = null;
let loadingPromise: Promise<LazyCircuitUiController> | null = null;
let latestDerived: DerivedWorkspace | null = null;

/** How much of the circuit UI is offered for the current project, see `circuitScopeOf`. */
export const getCircuitUiScope = (): CircuitUiScope => circuitScopeOf(state.circuit);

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

/**
 * Gives a servo or a motor driver a supply of its own: joins a battery that suits it, otherwise adds 4 AA with a common
 * ground. One undo step; afterwards the card of the battery is open.
 */
export async function giveOwnSupply(instanceId: string): Promise<void> {
  const { planOwnSupply } = await import('./circuit/module-supply-actions');
  const inst = state.active.find((i) => i.instanceId === instanceId);
  if (!inst) return;
  const entry = findCard(instanceId);
  const geom = getBoardGeometry();
  const plan = planOwnSupply({
    board: getActiveBoard(),
    circuit: state.circuit,
    active: state.active,
    supplies: computeSupplies(),
    inst,
    moduleBounds: entry ? getRotatedBoxBounds(entry.box) : null,
    boardBounds: { minX: geom.left, minY: geom.top, maxX: geom.right, maxY: geom.bottom },
    cards: getPlacedCardBounds(),
    gridStep: GRID_SNAP
  });
  if (!plan) return;
  setCircuit(plan.doc, plan.connect);
  appBus.emit('ui:toast', { msg: t('supply.ownDone', { name: getDisplayLabel(getCompDef(inst.compId)), ref: plan.refDes }) });
  if (!cachedCtrl) await loadController('modules');
  panToComponent(instanceId);
  appBus.emit('target:flash', { circuitPartId: plan.partId });
}

/** The other way round: a servo gets its 5 V from the board again, a motor driver has no motor supply any more. */
export function takeOffSupply(instanceId: string): void {
  editModule(instanceId, (inst, p) => { if (inst.supplyNets) disconnectModuleFromSource(p, inst); });
}

/** Draws only the parts and wires on the canvas, if the circuit is in sight. */
export function drawCircuitCanvas(): void {
  cachedCtrl?.drawCanvas();
}

export function notifyHardwareCircuitLocaleChange(): void {
  if (cachedCtrl && isDiscreteCircuitUiEnabled()) {
    cachedCtrl.onLocaleChange();
  }
}
