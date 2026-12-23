// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workbench Pointer, Wheel, Pinch-to-Zoom & Canvas HUD Event Bindings
import { BASE_VB } from '../../core/constants';
import { state } from '../../core/state';
import { $ } from '../dom-utils';
import {
  applyViewBox, clientToSvg, clientToSvgWithVb, refitView, zoomAt,
  resetViewFit, zoomToBoard, capturePointerSafe, releasePointerSafe,
  updateResetPositionsVisibility, autoLayoutComponents, refreshTouchHitSizes, scheduleTouchHitRefresh
} from './layout';
import { bindCanvasGestures, canvasDrags } from './canvas-drag';
import { compRotateHandlers, startCompDrag } from './component-cards';
import { setHoveredNet } from './wire-layer';
import { bindCanvasTouch, type CanvasTouch } from './touch-controller';
import { appBus } from '../../store/bus';
import {
  beginPlacementDrag, bindPlacementSession, dragPlacement, endPlacementDrag,
  isPlacementActive, movePlacement, notePlacementTouch, placeGhost, rotatePlacement
} from './placement/session';
import { createGestureMachine, pointerKind } from '../input/gestures';

/** Touch contacts live in `state.touchPointers` (shared with the tests). Thresholds of concept §8.3: 4 px mouse, 8 px touch and pen. */
const gestures = createGestureMachine({
  contacts: state.touchPointers,
  holds: (press) => touch?.holds(press) ?? false,
  onLongPress: (press) => touch?.longPress(press)
});
bindCanvasGestures(gestures);
let touch: CanvasTouch | null = null;

/** Stops the canvas pan; returns whether it had moved. */
function stopCanvasPan(): boolean {
  if (!state.panning) return false;
  const { pointerId, moved } = state.panning;
  releasePointerSafe(pointerId);
  state.panning = null;
  $('#masterSvg').classList.remove('panning');
  return moved;
}

/** The second finger starts the pinch (no-op unless exactly two contacts and no pinch yet). */
export function startPinchZoom() {
  const start = gestures.beginPinch();
  if (!start) return;
  const startVb = { ...state.vb };

  // A second finger always wins (#86): cancel a single-finger pan or any drag (#95: also of circuit parts, pins and
  // wires) and restore everything as it was before the press (nothing is committed, no undo step), then pinch.
  stopCanvasPan();
  canvasDrags.cancel();
  touch?.up(null);
  appBus.emit('tooltip:hide');

  state.pinch = { startVb, anchorSvg: clientToSvgWithVb(start.midX, start.midY, startVb) };
}

export function onPinchMove() {
  const pz = state.pinch;
  const frame = gestures.pinchFrame();
  if (!pz || !frame) return;
  const svg = $('#masterSvg');
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const { midX, midY } = frame;
  const newW = Math.max(BASE_VB.w / 4.5, Math.min(BASE_VB.w / 0.4, pz.startVb.w * frame.scale));
  const newH = newW * (BASE_VB.h / BASE_VB.w);

  const pxPerUnit = Math.min(rect.width / newW, rect.height / newH);
  const offX = (rect.width - newW * pxPerUnit) / 2;
  const offY = (rect.height - newH * pxPerUnit) / 2;

  state.vb = {
    x: pz.anchorSvg.x - (midX - rect.left - offX) / pxPerUnit,
    y: pz.anchorSvg.y - (midY - rect.top - offY) / pxPerUnit,
    w: newW,
    h: newH
  };
  applyViewBox();
}

/** Starts a canvas pan for `e` (shared by the normal pointer path and click-to-place). */
function startCanvasPan(svg: Element, e: PointerEvent): void {
  gestures.press(e);
  state.panning = {
    pointerId: e.pointerId,
    startClientX: e.clientX,
    startClientY: e.clientY,
    startVb: { ...state.vb },
    moved: false
  };
  svg.classList.add('panning');
}

export function bindViewportAndDragEvents() {
  const svg = $('#masterSvg');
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
    if (contacts >= 2 || state.pinch) {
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
    if (!isPlacementActive() || (e.pointerType !== 'touch' && state.pinch)) return;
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
    if (isPlacementActive() && e.pointerType !== 'touch' && !state.panning) movePlacement(null);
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
    if (state.resizingInspector || state.resizingSidebar) return;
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

    if (e.button !== 0 || state.pinch || canvasDrags.active || state.resizingInspector || state.resizingSidebar) return;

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
    if (state.pinch) { onPinchMove(); return; }
    if (placementDragId !== null) {
      if (e.pointerId === placementDragId) dragPlacement(clientToSvg(e.clientX, e.clientY));
      return;
    }
    if (canvasDrags.move(e)) return;
    if (!state.panning || e.pointerId !== state.panning.pointerId) return;

    if (gestures.movePress(e)?.dragStarted) {
      state.panning.moved = true;
      capturePointerSafe(state.panning.pointerId);
      canvasTouch.dismiss();
    }
    // Touch and pen: a tap may wobble, the canvas moves only once it is a pan; the mouse pans from the first pixel.
    if (!state.panning.moved && pointerKind(e.pointerType) !== 'mouse') return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.max(state.panning.startVb.w / rect.width, state.panning.startVb.h / rect.height);
    state.vb.x = state.panning.startVb.x - (e.clientX - state.panning.startClientX) * scale;
    state.vb.y = state.panning.startVb.y - (e.clientY - state.panning.startClientY) * scale;
    applyViewBox();
  };

  const handlePointerUp = (e: PointerEvent | null): void => {
    const pinchEnd = e ? gestures.liftContact(e) : null;

    if (state.pinch) {
      if (pinchEnd) {
        state.pinch = null;
        refreshTouchHitSizes(); // #86: zoom end
        state.suppressClick = true;
        setTimeout(() => { state.suppressClick = false; }, 100);
        // Smooth hand-off if one finger stays down after pinching
        const rem = pinchEnd.handoff;
        if (rem) {
          state.panning = { pointerId: rem.pointerId, startClientX: rem.clientX, startClientY: rem.clientY, startVb: { ...state.vb }, moved: true };
          svg.classList.add('panning');
        }
      }
      return;
    }

    const dragEnd = canvasDrags.end(e);
    if (dragEnd) {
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
      if (e && !state.panning?.moved) placeGhost(clientToSvg(e.clientX, e.clientY), e.altKey);
    }
    if (state.panning && (!e || e.pointerId === state.panning.pointerId)) {
      const press = e ? gestures.releasePress(e) : null;
      if (stopCanvasPan()) { state.suppressClick = true; setTimeout(() => { state.suppressClick = false; }, 60); }
      canvasTouch.up(press);
    }
  };

  // #95: the browser took the pointer away (system gesture, native long-press menu): never a tap and never a drop
  const handlePointerCancel = (e: PointerEvent): void => {
    if (state.pinch) { handlePointerUp(e); return; }
    gestures.liftContact(e);
    canvasTouch.up(null);
    if (canvasDrags.cancel(e)) return;
    if (e.pointerId === placementDragId) {
      placementDragId = null;
      endPlacementDrag();
    }
    if (e.pointerId === placementPointerId) placementPointerId = null;
    if (e.pointerId === state.panning?.pointerId) {
      gestures.cancelPress();
      stopCanvasPan();
    }
  };

  const handleWindowBlur = () => {
    gestures.reset(); // contacts (state.touchPointers), pinch and press
    state.pinch = null;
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
    if (!state.panning && !state.pinch && !canvasDrags.active && !isPlacementActive()) refitView();
  });

  $('#btnZoomIn').addEventListener('click', () => zoomAt(0.78, state.vb.x + state.vb.w / 2, state.vb.y + state.vb.h / 2));
  $('#btnZoomOut').addEventListener('click', () => zoomAt(1.28, state.vb.x + state.vb.w / 2, state.vb.y + state.vb.h / 2));
  $('#btnZoomPct').addEventListener('click', () => { state.vb = { ...BASE_VB }; applyViewBox(); });
  $('#btnZoomFit').addEventListener('click', resetViewFit);
  $('#btnZoomBoard').addEventListener('click', zoomToBoard);
  svg.addEventListener('dblclick', (e: any) => {
    if (
      e.target.closest('.comp-card-svg') ||
      e.target.closest('.circuit-card-group') ||
      e.target.closest('.circuit-wire-group') ||
      e.target.closest('.wire-drag-handle') ||
      e.target.closest('.wire-seg-hit') ||
      e.target.closest('.wire-hit-path') ||
      e.target.closest('[data-dip]') ||
      e.target.closest('.ob-pcb-hit')
    ) return;
    resetViewFit();
  });

  $('#btnAutoLayout')?.addEventListener('click', () => autoLayoutComponents());

  $('#btnResetPositions').addEventListener('click', () => {
    appBus.emit('history:push');
    state.active.forEach((i) => { i.customPos = null; i.rotation = 0; delete i.wireWaypoints; });
    updateResetPositionsVisibility();
    resetViewFit();
    appBus.emit('workspace:recompute');
  });
}
