// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Drag-to-Rewire: a wire end or an optional-pin pad on its way to another pin
import { state } from '../../../store/state';
import { showToast } from '../../dom-utils';
import { getCompDef } from '../../../core/hardware';
import type { Point2D } from '../../../core/routing';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { canvasSelection } from '../../../store/canvas-selection';
import { connectModulePin } from '../../../store/project';
import type { DragHandlers } from '../../input/drags';
import { pointerKind } from '../../input/gestures';
import { wireKeyOf } from '../canvas-drawing';
import { clientToSvg, capturePointerSafe, getCanvasSvg, releasePointerSafe } from '../shared';
import { connectToTarget, findDropTargets } from './drop-targets';
import { setHoveredNet } from './net-highlight';
import { renderDragOverlay } from './drag-overlay';
import { getModuleLinkHost } from './module-links';
import type { LockedDropTarget, WireDragMeta, WireDropTarget } from './types';

/** How near (canvas units) the pointer comes before the wire snaps in: the holes of a breadboard lie close together. */
function snapRadius(target: WireDropTarget): number {
  if (target.isCarrierHole) return 13;
  return target.isBreadboardTarget ? 26 : 18;
}
const LOCKED_RADIUS = 16;

function nearest<T extends { masterPt: Point2D }>(targets: readonly T[], at: Point2D, radiusOf: (target: T) => number): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const target of targets) {
    const dist = Math.hypot(target.masterPt.x - at.x, target.masterPt.y - at.y);
    if (dist >= radiusOf(target) || dist >= bestDist) continue;
    best = target;
    bestDist = dist;
  }
  return best;
}

/** Fades the wire that is being moved; returns how to undo that without rendering. */
function fadeWire(el: SVGElement | null): () => void {
  if (!el) return () => {};
  const looks = [['opacity', '0.18'], ['stroke-dasharray', '4,4']].map(([name, value]) => {
    const before = el.getAttribute(name);
    el.setAttribute(name, value);
    return { name, before };
  });
  return () => {
    for (const { name, before } of looks) {
      if (before === null) el.removeAttribute(name);
      else el.setAttribute(name, before);
    }
  };
}

/** The pin belongs to a part of the board: says so, and offers to switch that part off if this is possible. */
function reportLockedPin({ instanceId, compPinId }: WireDragMeta, locked: LockedDropTarget): void {
  const { boardPinId, onboardId, onboardName } = locked;
  const msg = t('toast.rewiredBlocked', { pin: boardPinId, name: onboardName || '' });
  if (!locked.canToggle || !onboardId) {
    showToast(msg);
    return;
  }
  showToast(msg, {
    actionLabel: t('toast.freeAndConnect', { name: onboardName || boardPinId }),
    duration: 5500,
    onAction: () => { connectModulePin(instanceId, compPinId, { boardPinId, freesOnboardId: onboardId }); }
  });
}

/** Picks the wire up: shows where it may go and selects its module. `null`: this pin cannot be moved. */
function pickWireUp(press: PointerEvent, meta: WireDragMeta): Pick<DragHandlers, 'move' | 'drop' | 'cancel'> | null {
  appBus.emit('tooltip:hide');
  setHoveredNet(null);
  const { instanceId, compPinId } = meta;
  const inst = state.active.find((i) => i.instanceId === instanceId);
  const def = getCompDef(inst?.compId ?? '');
  const pin = def?.pins.find((p) => p.id === compPinId);
  const targets = inst && def && pin ? findDropTargets(inst, def, pin) : null;
  if (!pin || !targets) return null;

  let cursorPt = clientToSvg(press.clientX, press.clientY);
  let snappedTarget: WireDropTarget | null = null;
  let hoveredLocked: LockedDropTarget | null = null;
  const draw = (): void => renderDragOverlay({
    design: state,
    startPt: meta.startPt,
    exitX: meta.exitX,
    vertical: meta.vertical,
    color: pin.color || '#94a3b8',
    validTargets: targets.valid,
    lockedTargets: targets.locked,
    snappedTarget,
    hoveredLocked,
    cursorPt
  });

  // Selected without drawing: a new wire end under the mouse would cost the browser the click and the double click that
  // follow (#128). For the same reason a cancel only puts back what the press changed.
  const selectedBefore = canvasSelection.get();
  canvasSelection.set({ kind: 'module', instanceId });
  const unfadeWire = fadeWire(document.querySelector<SVGElement>(`[data-wire-key="${wireKeyOf(instanceId, compPinId)}"]`));
  getCanvasSvg().classList.add('wiring-drag');
  draw();

  const putDown = (): void => {
    releasePointerSafe(press.pointerId);
    getCanvasSvg().classList.remove('wiring-drag');
    renderDragOverlay(null);
    unfadeWire();
  };

  return {
    move(ev) {
      cursorPt = clientToSvg(ev.clientX, ev.clientY);
      snappedTarget = nearest(targets.valid, cursorPt, snapRadius);
      hoveredLocked = snappedTarget ? null : nearest(targets.locked, cursorPt, () => LOCKED_RADIUS);
      draw();
    },
    drop() {
      putDown();
      if (snappedTarget?.part) {
        canvasSelection.set(selectedBefore);
        getModuleLinkHost()?.connect(instanceId, compPinId, snappedTarget.part);
        return;
      }
      const changed = snappedTarget ? connectToTarget(instanceId, compPinId, snappedTarget) : false;
      if (hoveredLocked) reportLockedPin(meta, hoveredLocked);
      if (!changed) appBus.emit('workspace:recompute'); // the drag selected the module
    },
    /** A second finger starts a pinch (#86), or the press ended in place. */
    cancel() {
      putDown();
      canvasSelection.set(selectedBefore);
    }
  };
}

/**
 * A rewire drag from a wire end or an optional-pin pad. The mouse picks a wire end up at once (`immediate`: the free
 * pins light up on the press); touch, pen and the pad wait for the drag threshold.
 */
export function wireDragHandlers(press: PointerEvent, meta: WireDragMeta, immediate = pointerKind(press.pointerType) === 'mouse'): DragHandlers {
  let wire = immediate ? pickWireUp(press, meta) : null;
  let started = immediate;
  let captured = false;
  return {
    immediate,
    move(ev, inPlace) {
      if (!started) {
        started = true;
        wire = pickWireUp(ev, meta);
      }
      if (!captured && !inPlace) { // not on the press: the double click on a wire end would go to the canvas (#128)
        captured = true;
        capturePointerSafe(press.pointerId);
      }
      wire?.move(ev);
    },
    drop: () => wire?.drop(),
    cancel: () => wire?.cancel()
  };
}
