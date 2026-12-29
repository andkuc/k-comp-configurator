// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Canvas Touch (#96, concept §8.3): the host of ui/input for the one <canvas> of the editor. A finger pans, drags what
// is selected or aims with a crosshair above it, two fingers pinch, taps and long-presses go to the touch model. The kind of
// pointer decides: the mouse handlers in interaction.ts never see a finger, a pen uses them with a drag threshold.
import type { HtmlValue } from '../../../core/html';
import { openActionSheet } from '../../../ui/input/action-sheet';
import { createDragController, type DragHandlers } from '../../../ui/input/drags';
import { createGestureMachine, type ClientPoint, type PressEnd } from '../../../ui/input/gestures';
import { createTouchModel, type TouchTarget } from '../../../ui/input/touch-model';
import type { ShieldInteractionController } from './interaction';
import { beginOutlineDrag } from './interaction-select';
import { aimsWithFinger, createAimDrag, setToolPoint, touchPointFor } from './touch-aim';
import {
  getMovableSelection,
  hitTestTouch,
  hitsSelection,
  isInGroup,
  outlineHandleAt,
  toggleInGroup,
  type CanvasPoint,
  type ShieldHit
} from './touch-hits';
import { shieldTouchTarget, type ShieldTargetHost } from './touch-targets';

export interface ShieldTouchHost extends Omit<ShieldTargetHost, 'isOutlineArmed' | 'armOutline'> {
  readonly interaction: ShieldInteractionController;
  getTooltipEl(): HTMLElement | null;
  /** Moves the crosshair, `null` hides it. */
  showAim(at: CanvasPoint | null): void;
  /** Grip beside the selection in canvas pixels, while it is shown. */
  getGripRect(): { x: number; y: number; w: number; h: number } | null;
  fitCanvas(): void;
  /** A press closes an open popover, like with the mouse. */
  closePopover(): void;
}

export interface ShieldTouchController {
  /** The last press on the canvas was a finger. */
  readonly fingerActive: boolean;
  bindCanvas(cv: HTMLCanvasElement): void;
  /** Drops everything that is running (new canvas, window blur, section change). */
  reset(): void;
}

export function createShieldTouch(host: ShieldTouchHost): ShieldTouchController {
  const { store, interaction } = host;
  let canvas: HTMLCanvasElement | null = null;
  let fingerActive = false;
  /** The last contact was a finger, or a pen that held: the double click that follows is not for the canvas. */
  let claimed = false;
  let outlineArmed = false;
  let pan: { startX: number; startY: number; panXUm: number; panYUm: number } | null = null;
  let pinch: { anchorXUm: number; anchorYUm: number; pxPerMm: number } | null = null;
  let pressAt: CanvasPoint | null = null;
  let infoShown = false;

  const toCanvas = (p: ClientPoint): CanvasPoint => {
    const r = canvas?.getBoundingClientRect();
    return { x: p.clientX - (r?.left ?? 0), y: p.clientY - (r?.top ?? 0) };
  };
  const worldAt = (e: ClientPoint): { xUm: number; yUm: number } => {
    const p = toCanvas(e);
    return store.screenToWorldUm(p.x, p.y);
  };

  // Every redraw of the HUD brings a new tooltip element, so the flag knows more than the DOM
  const isInfoShown = (): boolean => infoShown && host.getTooltipEl()?.classList.contains('hidden') === false;
  const hideInfo = (): void => {
    if (!infoShown) return;
    infoShown = false;
    interaction.hideTooltip();
    store.hoveredNetId = null;
    store.hoveredPad = null;
    host.drawCanvas();
  };

  /** Clear of the finger and inside the canvas. */
  const showTip = (at: CanvasPoint, content: HtmlValue): void => {
    interaction.showTooltip(at.x, at.y, content);
    const tip = host.getTooltipEl();
    if (!tip || !canvas) return;
    const maxLeft = canvas.clientWidth - tip.offsetWidth - 8;
    tip.style.left = `${Math.round(Math.max(8, Math.min(maxLeft, at.x - tip.offsetWidth / 2)))}px`;
    tip.style.top = `${Math.round(Math.max(8, at.y - tip.offsetHeight - 32))}px`;
  };

  const targetHost: ShieldTargetHost = {
    ...host,
    isOutlineArmed: () => outlineArmed,
    armOutline: (handle) => {
      outlineArmed = handle !== null;
      interaction.setHoveredOutline(handle);
    }
  };
  const disarmOutline = (): void => {
    if (outlineArmed) targetHost.armOutline(null);
  };

  const model = createTouchModel({
    showInfo(info, at) {
      if (info.netId) store.hoveredNetId = info.netId;
      host.drawCanvas();
      infoShown = true;
      showTip(toCanvas(at), info.html);
    },
    hideInfo,
    isInfoShown,
    openActions: (spec) => openActionSheet(spec, host.t('modal.close')),
    clearSelection() {
      disarmOutline();
      store.clearSelection();
      host.refreshPanels();
    },
    fit: host.fitCanvas
  });

  const chainFor = (hit: ShieldHit | null): TouchTarget[] => (hit ? [shieldTouchTarget(targetHost, hit)] : []);
  /** Only selecting tools have something to open; everywhere else a press belongs to the tool. */
  const hasActions = (): boolean => store.viewMode === '2d' && !store.placingFootprintId && ['select', 'group'].includes(store.toolMode);
  const holdTarget = (at: CanvasPoint): ShieldHit | null => {
    if (!hasActions()) return null;
    const hit = hitTestTouch(store, at);
    return hit && (store.toolMode !== 'group' || isInGroup(store, hit)) ? hit : null;
  };

  const gestures = createGestureMachine({
    holds: (p) => holdTarget(toCanvas(p)) !== null,
    onLongPress(p) {
      const hit = holdTarget(pressAt ?? toCanvas(p));
      stopPress();
      claimed = true;
      if (hit) model.longPress(chainFor(hit));
    }
  });
  const drags = createDragController(() => gestures);

  function stopPress(): void {
    pan = null;
    pressAt = null;
    if (!drags.cancel()) gestures.cancelPress();
    interaction.cancelDrag(); // a pen press runs in the mouse handlers
  }

  /** The drags of the mouse, started from the press point; the first move past the threshold sets them up. */
  const lazyDrag = (press: ClientPoint, begin: (world: { xUm: number; yUm: number }) => void): DragHandlers => {
    const from = worldAt(press);
    let started = false;
    return {
      move(e) {
        if (!started) {
          started = true;
          hideInfo();
          begin(from);
        }
        const world = worldAt(e);
        interaction.moveTool(world);
        interaction.showCursor(world);
      },
      drop: () => interaction.dropDrag(),
      cancel: () => { if (started) interaction.cancelDrag(); }
    };
  };

  const selectionDrag = (e: PointerEvent): DragHandlers | null => {
    const sel = getMovableSelection(store);
    if (!sel) return null;
    return lazyDrag(e, (w) => {
      const { select, draw, tools } = interaction.transient;
      if (sel.kind === 'part') {
        select.partDrag = {
          partId: sel.id, origXUm: sel.xUm, origYUm: sel.yUm,
          grabOffXUm: w.xUm - sel.xUm, grabOffYUm: w.yUm - sel.yUm, curXUm: sel.xUm, curYUm: sel.yUm
        };
      } else if (sel.kind === 'graphic') {
        draw.graphicDrag = { graphicId: sel.id, startXUm: w.xUm, startYUm: w.yUm, dxUm: 0, dyUm: 0 };
      } else {
        tools.groupDrag = { startXUm: w.xUm, startYUm: w.yUm, dxUm: 0, dyUm: 0 };
      }
    });
  };

  /** What one finger drags here; `null`: the view. */
  const dragAt = (e: PointerEvent, at: CanvasPoint): DragHandlers | null => {
    const grip = host.getGripRect();
    const onGrip = grip && at.x >= grip.x && at.x <= grip.x + grip.w && at.y >= grip.y && at.y <= grip.y + grip.h;
    if (onGrip && !aimsWithFinger(store)) return selectionDrag(e);
    if (aimsWithFinger(store)) return createAimDrag({ store, interaction, drawCanvas: host.drawCanvas, showAim: host.showAim, showTip, toCanvas });
    if (hitsSelection(store, at)) return selectionDrag(e);
    if (store.toolMode === 'group') {
      return lazyDrag(e, (w) => interaction.clickTool(w, { detail: 1, shiftKey: false }));
    }
    const handle = outlineArmed && store.toolMode === 'select' ? outlineHandleAt(store, at) : null;
    if (!handle) return null;
    return lazyDrag(e, () => beginOutlineDrag(store, handle, interaction.transient.select));
  };

  const tap = (at: CanvasPoint, end: PressEnd & { kind: 'tap' }): void => {
    if (aimsWithFinger(store) || ['rotate', 'name', 'value', 'ripup'].includes(store.toolMode)) {
      model.dismiss();
      setToolPoint(store, interaction, touchPointFor(store, at), end.count);
      return;
    }
    const hit = hitTestTouch(store, at);
    if (store.toolMode === 'group') {
      model.dismiss();
      if (hit) toggleInGroup(store, hit);
      else store.clearGroupSelection();
      host.refreshPanels();
      return;
    }
    if (hit?.kind !== 'outline') disarmOutline();
    if (hit?.kind === 'zone' && end.count === 2) {
      // Copper lies nearly everywhere, and two quick taps on a bare place of the board fit the view (#204)
      store.clearSelection();
      host.refreshPanels();
      model.tap([], end, 2);
      return;
    }
    model.tap(chainFor(hit), end, end.count);
  };

  const down = (e: PointerEvent): void => {
    if (store.viewMode !== '2d') return;
    if (gestures.addContact(e) === 2) {
      const start = gestures.beginPinch();
      if (!start) return;
      // The machine has already dropped the press; the drag goes back to where it was
      drags.cancel();
      pan = null;
      pressAt = null;
      model.dismiss();
      const mid = toCanvas({ clientX: start.midX, clientY: start.midY });
      const { panXUm, panYUm, pxPerMm } = store.viewport;
      pinch = { anchorXUm: panXUm + (mid.x / pxPerMm) * 1000, anchorYUm: panYUm + (mid.y / pxPerMm) * 1000, pxPerMm };
      return;
    }
    if (gestures.contactCount !== 1) return;
    const at = toCanvas(e);
    pressAt = at;
    if (drags.begin(e, () => dragAt(e, at))) return;
    gestures.press(e);
    pan = { startX: e.clientX, startY: e.clientY, panXUm: store.viewport.panXUm, panYUm: store.viewport.panYUm };
  };

  const movePinch = (): void => {
    const frame = gestures.pinchFrame();
    if (!frame || !pinch) return;
    const mid = toCanvas({ clientX: frame.midX, clientY: frame.midY });
    const vp = store.viewport;
    store.zoomAt(mid.x, mid.y, pinch.pxPerMm / frame.scale / vp.pxPerMm); // clamps; the pan below holds the anchor
    vp.panXUm = pinch.anchorXUm - (mid.x / vp.pxPerMm) * 1000;
    vp.panYUm = pinch.anchorYUm - (mid.y / vp.pxPerMm) * 1000;
    host.drawCanvas();
  };

  const move = (e: PointerEvent): void => {
    gestures.moveContact(e);
    if (pinch) return movePinch();
    if (drags.move(e) || !pan) return;
    if (!gestures.movePress(e)?.dragging) return;
    model.dismiss();
    store.viewport.panXUm = pan.panXUm - ((e.clientX - pan.startX) / store.viewport.pxPerMm) * 1000;
    store.viewport.panYUm = pan.panYUm - ((e.clientY - pan.startY) / store.viewport.pxPerMm) * 1000;
    host.drawCanvas();
  };

  /** Ends the pinch once a finger leaves; the other one goes on panning. */
  const lift = (e: PointerEvent): boolean => {
    const end = gestures.liftContact(e);
    if (!end) return false;
    pinch = null;
    const { handoff } = end;
    pan = {
      startX: handoff.clientX, startY: handoff.clientY, panXUm: store.viewport.panXUm, panYUm: store.viewport.panYUm
    };
    return true;
  };

  const up = (e: PointerEvent): void => {
    if (lift(e)) return;
    const at = pressAt;
    const end = drags.active ? drags.end(e)?.press ?? null : gestures.releasePress(e);
    if (!end) return;
    pan = null;
    pressAt = null;
    if (end.kind === 'tap' && at) tap(at, end);
  };

  const cancel = (e: PointerEvent): void => {
    if (lift(e)) return;
    if (drags.cancel(e)) pan = null;
    else if (pan) {
      pan = null;
      gestures.cancelPress();
    }
    pressAt = null;
  };

  /** Pen: the mouse handlers do the work, behind a drag threshold, and a hold opens the actions. */
  const penEvent = (e: PointerEvent): boolean => {
    if (e.type === 'pointerdown') {
      if (e.button !== 0 || !hasActions()) return false;
      pressAt = toCanvas(e);
      gestures.press(e);
      return false;
    }
    if (e.type === 'pointermove') return pressAt !== null && gestures.movePress(e)?.dragging === false;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      pressAt = null;
      gestures.releasePress(e);
    }
    return false;
  };

  const HANDLERS: Record<string, (e: PointerEvent) => void> = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel };

  const onPointer = (e: PointerEvent): void => {
    if (e.type === 'pointerdown') {
      claimed = e.pointerType === 'touch';
      if (e.pointerType !== 'pen') fingerActive = claimed;
      if (claimed) host.closePopover();
      else hideInfo();
    }
    if (e.pointerType === 'touch') {
      e.stopImmediatePropagation(); // also `pointerleave`, which follows every lifted finger
      if (e.type === 'pointerdown') {
        e.preventDefault();
        if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); // puts the on-screen keyboard away
      }
      HANDLERS[e.type]?.(e);
    } else if (e.pointerType === 'pen' && penEvent(e)) {
      e.stopImmediatePropagation();
    }
  };

  const reset = (): void => {
    drags.cancel();
    gestures.reset();
    pan = null;
    pinch = null;
    pressAt = null;
    host.showAim(null);
    hideInfo();
  };

  return {
    get fingerActive(): boolean {
      return fingerActive;
    },
    bindCanvas(cv) {
      reset();
      disarmOutline();
      canvas = cv;
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave'] as const) {
        cv.addEventListener(type, onPointer, true);
      }
      cv.addEventListener('dblclick', (e) => { if (claimed) e.stopImmediatePropagation(); }, true);
    },
    reset
  };
}
