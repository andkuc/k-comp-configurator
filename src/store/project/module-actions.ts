// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Modules: add and remove
import { getActiveBoard } from '../../boards';
import {
  applyPlannedInstance, autoConnectPendingPins, getAddBlockedReason, getCompDef, getDisplayLabel, getEffectiveMaxPerDesign,
  planComponentInstance, rebalanceOverflowPowerPins,
  type ComponentInstancePlan, type PlacementOptions, type PlanBlockedReason, type PlanComponentOptions, type PlannedComponentInstance
} from '../../core/hardware';
import { project } from '../../core/project-state';
import { t, tComp } from '../../i18n/index';
import type { ActiveComponentInstance, ComponentDef, ComponentPinSpec } from '../../types';
import { appBus } from '../bus';
import { canvasSelection } from '../canvas-selection';
import { loadArt } from './art';
import { changeProject } from './change';
import { findModule } from './module-edit';
import { flash, notifyToast } from './notice';
import { performUndo } from './replace';

function notifyAddBlocked(compId: string, def: ComponentDef, reason: PlanBlockedReason): void {
  if (reason === 'max-per-design') {
    const existing = project.active.find((a) => a.compId === compId);
    if (existing) {
      canvasSelection.set({ kind: 'module', instanceId: existing.instanceId });
      appBus.emit('workspace:recompute');
    }
    const eff = getEffectiveMaxPerDesign(project, compId);
    const why = eff.limitedByDriver && eff.packId && eff.driverMax !== null
      ? t('toast.driverLimitReason', { pack: eff.packId, max: eff.driverMax, mode: eff.multiInstanceMode || 'singleton' })
      : (tComp(def, 'maxReason') || t('toast.hardwareLimit'));
    notifyToast(t('toast.maxComp', { max: eff.max, name: getDisplayLabel(def), reason: why }));
  } else if (reason === 'slot-unsupported') {
    notifyToast(t('toast.slotUnsupported', { name: getDisplayLabel(def), board: getActiveBoard().shortName }));
  }
}

/** Says what is special about a new module. The reaction of the compact layout belongs to the UI, see ui/layout/mobile-view.ts (#88). */
function announceAdded(def: ComponentDef, inst: ActiveComponentInstance, unassignedPins: ReadonlyArray<ComponentPinSpec>): void {
  const onHeader = inst.i2cHeader ? project.active.filter((a) => a.i2cHeader === inst.i2cHeader).length : 0;
  let notice: 'pins-unassigned' | 'i2c-expanded' | null = null;
  if (unassignedPins.length) {
    const pins = unassignedPins.map((p) => `${p.id} (${(p.allowedTypes || ['IO']).join('/')})`).join(', ');
    notifyToast(t('toast.actionNeededAdd', { name: getDisplayLabel(def), pins }));
    notice = 'pins-unassigned';
  } else if (getActiveBoard().capabilities.hasBreadboard && onHeader >= 2) {
    notifyToast(t('toast.i2cExpanded', { header: inst.i2cHeader }));
    notice = 'i2c-expanded';
  }
  appBus.emit('hardware:instanceAdded', { instanceId: inst.instanceId, compId: inst.compId, notice });
}

/** Plans a module for click-to-place (no change, no toasts). */
export const planModulePlacement = (compId: string): ComponentInstancePlan => planComponentInstance(project, compId);

/** Gets the picture for the placement ghost, then plans the module. */
export async function prepareModulePlacement(compId: string): Promise<ComponentInstancePlan> {
  if (!getAddBlockedReason(project, compId)) await loadArt(project.boardId, [compId]);
  return planModulePlacement(compId);
}

/** Puts a planned module on the canvas and selects it. */
export function placePlannedComponent(planned: PlannedComponentInstance, placement: PlacementOptions = {}): ActiveComponentInstance | null {
  const def = getCompDef(planned.draft.compId);
  if (!def) return null;
  const { result: inst } = changeProject((p) => applyPlannedInstance(p, planned, placement), {
    beforeDraw: (added) => {
      canvasSelection.set({ kind: 'module', instanceId: added.instanceId });
      announceAdded(def, added, planned.unassignedPins);
    }
  });
  flash(inst.instanceId);
  return inst;
}

/** Adds a module at once (Shift+click, the catalog without click-to-place). */
export async function addComponent(compId: string, opts: PlanComponentOptions = {}): Promise<void> {
  const def = getCompDef(compId);
  if (!def) return;
  // The picture first: the plan has to fit the design as it is when the module goes in, also after two quick clicks.
  if (!getAddBlockedReason(project, compId)) {
    const art = loadArt(project.boardId, [compId]);
    if (typeof art !== 'boolean') await art;
  }
  const plan = planComponentInstance(project, compId, opts);
  if (plan.blockedReason) notifyAddBlocked(compId, def, plan.blockedReason);
  else placePlannedComponent(plan);
}

export function removeComponent(instanceId: string): void {
  const found = findModule(instanceId);
  if (!found) return;
  const { result: reconnected } = changeProject((p) => {
    p.active = p.active.filter((i) => i.instanceId !== instanceId);
    rebalanceOverflowPowerPins(p);
    return autoConnectPendingPins(p);
  });
  notifyToast(
    reconnected.length ? t('toast.autoConnected', { list: reconnected.join(', ') }) : t('toast.removedComp', { name: getDisplayLabel(found.def) }),
    { actionLabel: t('toast.undoBtn'), onAction: () => { void performUndo(); } }
  );
}
