// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workbench Pointer, Wheel, Pinch-to-Zoom & Canvas HUD Event Bindings
import { BASE_VB } from '../../core/constants';
import type { Point2D } from '../../core/routing';
import type { ViewBoxRect } from '../../types';
import { $, must } from '../dom-utils';
import {
  autoLayoutComponents, refitView, refreshTouchHitSizes, resetModulePositions, resetViewFit, scheduleTouchHitRefresh,
  showView, zoomAt, zoomToBoard
} from './layout';
import { bindCanvasGestures, canvasDrags } from './canvas-drag';
import { clearCanvasSelection, getPendingLink, type PendingLink } from './canvas-selection';
import { compRotateHandlers, startCompDrag } from './card-drag';
import { ignoreNextClick, isClickIgnored } from './click-guard';
import { capturePointerSafe, clientToSvg, clientToSvgWithVb, getCanvasSvg, releasePointerSafe } from './shared';
import { getViewBox } from './view-box';
import { setHoveredNet } from './wire-layer';
import { bindCanvasTouch, type CanvasTouch } from './touch-controller';
import { appBus } from '../../store/bus';
import {
  beginPlacementDrag, bindPlacementSession, dragPlacement, endPlacementDrag,
  isPlacementActive, movePlacement, notePlacementTouch, placeGhost, rotatePlacement
} from './placement/session';
import { createGestureMachine, pointerKind } from '../input/gestures';
import { isPanelResizing } from '../inspector/resizers';

/** Thresholds of concept §8.3: 4 px mouse, 8 px touch and pen. */
const gestures = createGestureMachine({
  holds: (press) => touch?.holds(press) ?? false,
  onLongPress: (press) => touch?.longPress(press)
});
bindCanvasGestures(gestures);
let touch: CanvasTouch | null = null;

interface CanvasPan {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startVb: Readonly<ViewBoxRect>;
  moved: boolean;
}

interface CanvasPinch {
  readonly startVb: Readonly<ViewBoxRect>;
  /** The point of the canvas that stays between the two fingers. */
  readonly anchorSvg: Readonly<Point2D>;
}

let pan: CanvasPan | null = null;
let pinch: CanvasPinch | null = null;

/** Everything on the canvas that a click means something to; a click beside it lets go of the selection. */
const CANVAS_THINGS = [
  '.comp-card-svg', '.wire-drag-handle', '.wire-seg-hit', '.wire-hit-path', '.circuit-card-group', '.circuit-wire-group',
  '[data-dip]', '.ob-pcb-hit'
].join(', ');

const isBackground = (e: Event): boolean => !(e.target instanceof Element && e.target.closest(CANVAS_THINGS));

/** A click on a board pin ends the wire that waits for one, a click elsewhere gives it up. Pins of the circuit do that themselves. */
function endLink(link: PendingLink, target: EventTarget | null): void {
  const pinId = target instanceof Element ? target.closest('.kcomp-pin-hit')?.getAttribute('data-pin') : null;
  if (pinId) link.toBoardPin(pinId);
  else link.cancel();
}

/** Stops the canvas pan; returns whether it had moved. */
function stopCanvasPan(): boolean {
  if (!pan) return false;
  const { pointerId, moved } = pan;
  releasePointerSafe(pointerId);
  pan = null;
  getCanvasSvg().classList.remove('panning');
  return moved;
}

/** The second finger starts the pinch (no-op unless exactly two contacts and no pinch yet). */
function startPinchZoom(): void {
  const start = gestures.beginPinch();
  if (!start) return;
  const startVb = getViewBox();

  // A second finger always wins (#86): cancel a single-finger pan or any drag (#95: also of circuit parts, pins and
  // wires) and restore everything as it was before the press (nothing is committed, no undo step), then pinch.
  stopCanvasPan();
  canvasDrags.cancel();
  touch?.up(null);
  appBus.emit('tooltip:hide');

  pinch = { startVb, anchorSvg: clientToSvgWithVb(start.midX, start.midY, startVb) };
}

function movePinch({ startVb, anchorSvg }: CanvasPinch): void {
  const frame = gestures.pinchFrame();
  if (!frame) return;
  const rect = getCanvasSvg().getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const { midX, midY } = frame;
  const newW = Math.max(BASE_VB.w / 4.5, Math.min(BASE_VB.w / 0.4, startVb.w * frame.scale));
  const newH = newW * (BASE_VB.h / BASE_VB.w);

  const pxPerUnit = Math.min(rect.width / newW, rect.height / newH);
  const offX = (rect.width - newW * pxPerUnit) / 2;
  const offY = (rect.height - newH * pxPerUnit) / 2;

  showView({
    x: anchorSvg.x - (midX - rect.left - offX) / pxPerUnit,
    y: anchorSvg.y - (midY - rect.top - offY) / pxPerUnit,
    w: newW,
    h: newH
  });
}

/** Starts a canvas pan for `e` (shared by the normal pointer path and click-to-place). */
function startCanvasPan(svg: Element, e: PointerEvent): void {
  gestures.press(e);
  pan = { pointerId: e.pointerId, startClientX: e.clientX, startClientY: e.clientY, startVb: getViewBox(), moved: false };
  svg.classList.add('panning');
}

export function bindViewportAndDragEvents() {
  const svg = getCanvasSvg();
  // Before every other listener: it decides whose click, double click and context menu follow a contact (#95)
  const canvasTouch = bindCanvasTouch(svg, {
    startPan: (e) => startCanvasPan(svg, e),
    stopPress() {
      stopCanvasPan();
      canvasDrags.cancel();
      gestures.cancelPress();
    },
    fit: resetViewFit
  });
  touch = canvasTouch;

  svg.addEventListener('wheel', (e: any) => {
    e.preventDefault();
    canvasTouch.dismiss();
    const pt = clientToSvg(e.clientX, e.clientY);
    zoomAt(e.deltaY < 0 ? 0.87 : 1.15, pt.x, pt.y);
    if (isPlacementActive()) movePlacement(pt, e.altKey);
  }, { passive: false });

  // Click-to-place (#70): an open placement session owns canvas input (capture phase, before cards, pins, DIP
  // switches and optional-pin pads). Mouse / pen: a click places, a drag > 4 px pans, a right-click rotates by 90°
  // (`Shift`: −90°, like `R` / `Shift+R`); the context menu stays closed.
  // Touch (#72): one finger on the ghost drags it, elsewhere it pans (also over cards), two fingers pinch-zoom;
  // a tap never places — ✓ in the hint bar does.
  bindPlacementSession();
  let placementPointerId: number | null = null;
  let placementDragId: number | null = null;
  const swallowUntil = { click: 0, contextmenu: 0, dblclick: 0 };
  const onPlacementTouchDown = (e: PointerEvent): void => {
    const contacts = gestures.addContact(e);
    notePlacementTouch();
    if (contacts >= 2 || pinch) {
      // §7: a second finger turns the ghost drag (or pan) into a pinch zoom; the ghost stays where it was.
      if (placementDragId !== null) {
        placementDragId = null;
        endPlacementDrag();
      }
      startPinchZoom();
      return;
    }
    if (beginPlacementDrag(clientToSvg(e.clientX, e.clientY))) {
      placementDragId = e.pointerId;
      return;
    }
    startCanvasPan(svg, e);
  };
  svg.addEventListener('pointerdown', (e: PointerEvent) => {
    if (!isPlacementActive() || (e.pointerType !== 'touch' && pinch)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    appBus.emit('tooltip:hide');
    const now = Date.now();
    swallowUntil.click = now + 1000;
    swallowUntil.contextmenu = now + 1000;
    swallowUntil.dblclick = now + 700;
    if (e.pointerType === 'touch') {
      onPlacementTouchDown(e);
      return;
    }
    if (e.button === 2) {
      rotatePlacement(e.shiftKey ? -90 : 90);
      return;
    }
    if (e.button !== 0) return;
    placementPointerId = e.pointerId;
    movePlacement(clientToSvg(e.clientX, e.clientY), e.altKey);
    startCanvasPan(svg, e);
  }, true);
  for (const type of ['click', 'contextmenu', 'dblclick'] as const) {
    svg.addEventListener(type, (e: Event) => {
      if (!isPlacementActive() && Date.now() > swallowUntil[type]) return;
      swallowUntil[type] = 0;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);
  }
  svg.addEventListener('pointermove', (e: PointerEvent) => {
    if (isPlacementActive() && e.pointerType !== 'touch') movePlacement(clientToSvg(e.clientX, e.clientY), e.altKey);
  });
  svg.addEventListener('pointerleave', (e: PointerEvent) => {
    if (isPlacementActive() && e.pointerType !== 'touch' && !pan) movePlacement(null);
  });

  // Prevent iOS Safari native gesture hijack on the SVG workbench
  svg.addEventListener('gesturestart', (e: any) => e.preventDefault(), { passive: false });
  svg.addEventListener('gesturechange', (e: any) => e.preventDefault(), { passive: false });

  // Two-finger pinch (#86): touch pointers are tracked in the capture phase, before rewire handles and wire
  // segments stop the event, so the pinch also counts a first finger that started a drag there. A second finger
  // always wins: startPinchZoom() cancels and restores the running drag, and the finger never reaches its target.
  // The first finger belongs to the touch controller (#95): it taps, drags what is selected, or pans.
  svg.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType === 'pen') canvasTouch.penDown(e);
    if (e.pointerType !== 'touch') return;
    const contacts = gestures.addContact(e);
    if (isPanelResizing()) return;
    if (contacts < 2) {
      canvasTouch.down(e);
      return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
    appBus.emit('tooltip:hide');
    startPinchZoom();
  }, true);

  // Mouse and pen, delegated on #masterSvg: handles wires, rotation, card drag, and canvas pan
  svg.addEventListener('pointerdown', (e: any) => {
    appBus.emit('tooltip:hide');

    if (e.button !== 0 || pinch || canvasDrags.active || isPanelResizing()) return;

    // 1. Wire drag handles, discrete circuit parts/pins/wires & draggable Manhattan wire segments take top priority
    if (
      e.target.closest('.wire-drag-handle') ||
      e.target.closest('.wire-seg-hit') ||
      e.target.closest('.circuit-card-group') ||
      e.target.closest('.circuit-pin-hit') ||
      e.target.closest('.circuit-wire-group') ||
      e.target.closest('[data-dip]')
    ) return;

    // 1a. Quick +90° rotate button on card header
    if (e.target.closest('.comp-quick-btn') || e.target.closest('.comp-quick-rotate')) return;

    // 1b. Component mouse/touch-rotation handle
    const rotEl = e.target.closest('.comp-rotate-handle');
    if (rotEl) {
      e.preventDefault();
      canvasDrags.begin(e, () => compRotateHandlers(e, rotEl.getAttribute('data-inst-id')));
      return;
    }

    // 2. External component card drag-to-position
    const cardEl = e.target.closest('.comp-card-svg');
    const instId = cardEl && cardEl.getAttribute('data-inst-id');
    if (instId) {
      canvasDrags.begin(e, () => startCompDrag(e, instId));
      return;
    }

    // 3. Otherwise pan the canvas
    e.preventDefault();
    startCanvasPan(svg, e);
  });

  const handlePointerMove = (e: PointerEvent): void => {
    gestures.moveContact(e);
    if (pinch) { movePinch(pinch); return; }
    if (placementDragId !== null) {
      if (e.pointerId === placementDragId) dragPlacement(clientToSvg(e.clientX, e.clientY));
      return;
    }
    if (canvasDrags.move(e)) return;
    if (!pan || e.pointerId !== pan.pointerId) return;

    if (gestures.movePress(e)?.dragStarted) {
      pan.moved = true;
      capturePointerSafe(pan.pointerId);
      canvasTouch.dismiss();
    }
    // Touch and pen: a tap may wobble, the canvas moves only once it is a pan; the mouse pans from the first pixel.
    if (!pan.moved && pointerKind(e.pointerType) !== 'mouse') return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const { startVb, startClientX, startClientY } = pan;
    const scale = Math.max(startVb.w / rect.width, startVb.h / rect.height);
    showView({ ...startVb, x: startVb.x - (e.clientX - startClientX) * scale, y: startVb.y - (e.clientY - startClientY) * scale });
  };

  const handlePointerUp = (e: PointerEvent | null): void => {
    const pinchEnd = e ? gestures.liftContact(e) : null;

    if (pinch) {
      if (pinchEnd) {
        pinch = null;
        refreshTouchHitSizes(); // #86: zoom end
        ignoreNextClick();
        // The finger that stays down goes on moving the view
        const { pointerId, clientX, clientY } = pinchEnd.handoff;
        pan = { pointerId, startClientX: clientX, startClientY: clientY, startVb: getViewBox(), moved: true };
        svg.classList.add('panning');
      }
      return;
    }

    const dragEnd = canvasDrags.end(e);
    if (dragEnd) {
      if (dragEnd.dropped) ignoreNextClick();
      canvasTouch.up(dragEnd.dropped ? null : dragEnd.press);
      return;
    }
    if (placementDragId !== null && (!e || e.pointerId === placementDragId)) {
      placementDragId = null;
      endPlacementDrag();
      return;
    }
    if (placementPointerId !== null && (!e || e.pointerId === placementPointerId)) {
      placementPointerId = null;
      // A press without movement places the ghost; a drag only panned the canvas.
      if (e && !pan?.moved) placeGhost(clientToSvg(e.clientX, e.clientY), e.altKey);
    }
    if (pan && (!e || e.pointerId === pan.pointerId)) {
      const press = e ? gestures.releasePress(e) : null;
      if (stopCanvasPan()) ignoreNextClick();
      canvasTouch.up(press);
    }
  };

  // #95: the browser took the pointer away (system gesture, native long-press menu): never a tap and never a drop
  const handlePointerCancel = (e: PointerEvent): void => {
    if (pinch) { handlePointerUp(e); return; }
    gestures.liftContact(e);
    canvasTouch.up(null);
    if (canvasDrags.cancel(e)) return;
    if (e.pointerId === placementDragId) {
      placementDragId = null;
      endPlacementDrag();
    }
    if (e.pointerId === placementPointerId) placementPointerId = null;
    if (e.pointerId === pan?.pointerId) {
      gestures.cancelPress();
      stopCanvasPan();
    }
  };

  const handleWindowBlur = () => {
    gestures.reset(); // contacts, pinch and press
    pinch = null;
    setHoveredNet(null);
    appBus.emit('tooltip:hide');
    handlePointerUp(null);
    movePlacement(null);
  };

  svg.addEventListener('pointerleave', (e: PointerEvent) => {
    if (e.pointerType === 'touch' || canvasDrags.active) return;
    setHoveredNet(null);
    appBus.emit('tooltip:hide');
  });

  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
  window.addEventListener('blur', handleWindowBlur);
  // #86: a resize can cross the 1024 px desktop width or change the canvas scale (rotation, split screen)
  window.addEventListener('resize', () => { canvasTouch.dismiss(); scheduleTouchHitRefresh(); });
  appBus.on('workspace:changed', () => canvasTouch.dismiss());
  // #97: never under a finger or a ghost
  appBus.on('viewport:refit', () => {
    if (!pan && !pinch && !canvasDrags.active && !isPlacementActive()) refitView();
  });

  const zoomAtCentre = (factor: number): void => {
    const { x, y, w, h } = getViewBox();
    zoomAt(factor, x + w / 2, y + h / 2);
  };
  must('#btnZoomIn').addEventListener('click', () => zoomAtCentre(0.78));
  must('#btnZoomOut').addEventListener('click', () => zoomAtCentre(1.28));
  must('#btnZoomPct').addEventListener('click', () => showView(BASE_VB));
  must('#btnZoomFit').addEventListener('click', resetViewFit);
  must('#btnZoomBoard').addEventListener('click', zoomToBoard);
  svg.addEventListener('dblclick', (e: Event) => {
    if (isBackground(e)) resetViewFit();
  });
  svg.addEventListener('click', (e: Event) => {
    if (isClickIgnored()) return;
    const link = getPendingLink();
    if (link) endLink(link, e.target);
    else if (isBackground(e)) clearCanvasSelection();
  });

  $('#btnAutoLayout')?.addEventListener('click', () => autoLayoutComponents());

  must('#btnResetPositions').addEventListener('click', () => resetModulePositions());
}
