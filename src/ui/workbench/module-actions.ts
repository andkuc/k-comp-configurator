// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Module Actions (#95): what a card, its wires and its pads offer a finger. The entries of the action sheet do what
// [i] [↻] [✕], right-click and double-click do with the mouse.
import { getDisplayLabel, removeComponent } from '../../core/hardware';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import type { ActiveComponentInstance, ComponentDef } from '../../types';
import type { ActionSheetSpec, SheetAction } from '../input/action-sheet';
import type { TouchTarget } from '../input/touch-model';
import { registerSelectionOwner, selectOnly } from './canvas-selection';
import { updateResetPositionsVisibility } from './layout';

/** The selected module; `state.focusedId` behind an accessor (set by component-cards.ts). */
export interface ModuleFocus {
  get(): string | null;
  set(instanceId: string | null): void;
}

let focus: ModuleFocus | null = null;

export function bindModuleFocus(next: ModuleFocus): void {
  focus = next;
  registerSelectionOwner('module', {
    clear() {
      if (!next.get()) return false;
      next.set(null);
      return true;
    }
  });
}

const isTurned = (inst: ActiveComponentInstance): boolean => Boolean(inst.rotation && inst.rotation % 360 !== 0);

/** Turns to the next quarter. Module wires with a manual path go back to automatic routing. */
export function rotateModule(inst: ActiveComponentInstance, deltaDeg: number): void {
  appBus.emit('history:push');
  inst.rotation = ((Math.round(((inst.rotation || 0) + deltaDeg) / 90) * 90) % 360 + 360) % 360;
  delete inst.wireWaypoints;
  focus?.set(inst.instanceId);
  updateResetPositionsVisibility();
  appBus.emit('workspace:recompute');
}

/**
 * Back to the automatic position and 0°, or only to 0°, as one undo step (#126); without anything to reset, nothing happens.
 * A turned module also loses its manual wire paths, as in `rotateModule()`: they were drawn for the old angle.
 */
export function resetModule(inst: ActiveComponentInstance, def: ComponentDef, what: 'placement' | 'rotation'): void {
  const turned = isTurned(inst);
  const moved = what === 'placement' && Boolean(inst.customPos);
  if (!turned && !moved) return;
  appBus.emit('history:push');
  if (moved) inst.customPos = null;
  if (turned) delete inst.wireWaypoints;
  inst.rotation = 0;
  updateResetPositionsVisibility();
  const msg = what === 'placement' ? t('toast.resetCardPos', { name: def.name }) : t('toast.resetCardRot', { name: def.name });
  appBus.emit('ui:toast', { msg });
  appBus.emit('workspace:recompute');
}

function moduleActions(inst: ActiveComponentInstance, def: ComponentDef): SheetAction[] {
  const actions: SheetAction[] = [];
  if (!def.onboardWirelessSlot) {
    actions.push({ icon: '↻', label: t('action.rotate'), run: () => rotateModule(inst, 90) });
  }
  actions.push({ icon: 'ℹ', label: t('action.info'), run: () => appBus.emit('modal:openComponentInfo', { compId: def.id }) });
  if (!def.onboardWirelessSlot && (inst.customPos || isTurned(inst))) {
    actions.push({ icon: '↺', label: t('action.resetPos'), run: () => resetModule(inst, def, 'placement') });
  }
  actions.push({ icon: '✕', label: t('action.remove'), danger: true, run: () => removeComponent(inst.instanceId) });
  return actions;
}

/** Selection and action sheet of a module, for every element that belongs to it; `own` actions come first. */
export function moduleTouch(
  inst: ActiveComponentInstance,
  def: ComponentDef,
  own?: () => { title: string; actions: SheetAction[] }
): Required<Pick<TouchTarget, 'isSelected' | 'select' | 'actions'>> {
  return {
    isSelected: () => focus?.get() === inst.instanceId,
    select: () => selectOnly(() => focus?.set(inst.instanceId)),
    actions(): ActionSheetSpec {
      const first = own?.();
      return {
        title: first?.title ?? getDisplayLabel(def),
        actions: [...(first?.actions ?? []), ...moduleActions(inst, def)]
      };
    }
  };
}
