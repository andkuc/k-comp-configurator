// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Workbench Pointer, Wheel, Pinch-to-Zoom & Canvas HUD Event Bindings
import { BASE_VB } from '../../core/constants';
import { state } from '../../core/state';
import { $ } from '../dom-utils';
import {
  applyViewBox, clientToSvg, clientToSvgWithVb, zoomAt,
  resetViewFit, zoomToBoard, capturePointerSafe, releasePointerSafe,
  updateResetPositionsVisibility, autoLayoutComponents, refreshTouchHitSizes, scheduleTouchHitRefresh
} from './layout';
import {
  startCompDrag, onCompDragMove, onCompDragEnd,
  startCompRotate, onCompRotateMove, onCompRotateEnd,
  renderDockedComponentsAndWires
} from './component-cards';
import {
  setHoveredNet, onWireDragMove, onWireDragEnd, cancelWireDrag,
  onSegmentDragMove, onSegmentDragEnd, cancelSegmentDrag
} from './wire-layer';
import { appBus } from '../../store/bus';
import {
  beginPlacementDrag, bindPlacementSession, dragPlacement, endPlacementDrag,
  isPlacementActive, movePlacement, notePlacementTouch, placeGhost, rotatePlacement
} from './placement/session';

export function startPinchZoom() {
  if (state.touchPointers.size < 2) return;
  const pts = Array.from(state.touchPointers.values());
  const p1 = pts[0];
  const p2 = pts[1];
  const startDist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
  const midX = (p1.clientX + p2.clientX) / 2;
  const midY = (p1.clientY + p2.clientY) / 2;
  const startVb = { ...state.vb };

  // A second finger always wins (#86): cancel a single-finger pan, rewire, segment or card drag/rotate and restore
  // the wire or card as it was before the press (nothing is committed, no undo step), then pinch.
  if (state.panning) {
    releasePointerSafe(state.panning.pointerId);
    state.panning = null;
    $('#masterSvg').classList.remove('panning');
  }
  if (state.dragWire) cancelWireDrag();
  if (state.dragWireSeg) cancelSegmentDrag();
  if (state.dragComp) {
    const dc = state.dragComp;
    releasePointerSafe(dc.pointerId);
    if (dc.entry.cardG) dc.entry.cardG.classList.remove('is-dragging');
    $('#masterSvg').classList.remove('comp-dragging');
    state.dragComp = null;
    if (dc.moved) {
      const inst = state.active.find((i) => i.instanceId === dc.instanceId);
      if (inst) inst.customPos = dc.origCustomPos ?? null;
      updateResetPositionsVisibility();
      renderDockedComponentsAndWires();
    }
  }
  if (state.rotateComp) {
    const rc = state.rotateComp;
    releasePointerSafe(rc.pointerId);
    if (rc.entry.cardG) rc.entry.cardG.classList.remove('is-rotating');
    $('#masterSvg').classList.remove('comp-rotating');
    $('#dragOverlayLayer').innerHTML = '';
    state.rotateComp = null;
    if (rc.moved) {
      const inst = state.active.find((i) => i.instanceId === rc.instanceId);
      if (inst) inst.rotation = rc.origRot;
      updateResetPositionsVisibility();
      renderDockedComponentsAndWires();
    }
  }
  appBus.emit('tooltip:hide');

  state.pinch = {
    startDist: Math.max(startDist, 10),
    startVb,
    anchorSvg: clientToSvgWithVb(midX, midY, startVb)
  };
}

export function onPinchMove() {
  const pz = state.pinch;
  if (!pz || state.touchPointers.size < 2) return;
  const svg = $('#masterSvg');
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const pts = Array.from(state.touchPointers.values());
  const p1 = pts[0];
  const p2 = pts[1];
  const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
  if (dist < 4) return;

  const midX = (p1.clientX + p2.clientX) / 2;
  const midY = (p1.clientY + p2.clientY) / 2;
  const scaleFactor = pz.startDist / dist;
  const newW = Math.max(BASE_VB.w / 4.5, Math.min(BASE_VB.w / 0.4, pz.startVb.w * scaleFactor));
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

  svg.addEventListener('wheel', (e: any) => {
    e.preventDefault();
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
    state.touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    notePlacementTouch();
    if (state.touchPointers.size >= 2 || state.pinch) {
      // §7: a second finger turns the ghost drag (or pan) into a pinch zoom; the ghost stays where it was.
      if (placementDragId !== null) {
        placementDragId = null;
        endPlacementDrag();
      }
      if (state.touchPointers.size === 2 && !state.pinch) startPinchZoom();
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
  svg.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    state.touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    if (state.touchPointers.size < 2 || state.resizingInspector || state.resizingSidebar) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    appBus.emit('tooltip:hide');
    if (state.touchPointers.size === 2 && !state.pinch) startPinchZoom();
  }, true);

  // Unified delegated pointerdown on #masterSvg: handles wires, rotation, card drag, and canvas pan
  svg.addEventListener('pointerdown', (e: any) => {
    appBus.emit('tooltip:hide');

    if ((e.pointerType !== 'touch' && e.button !== 0) || state.pinch || state.dragWire || state.dragWireSeg || state.dragComp || state.rotateComp || (state.resizingInspector || state.resizingSidebar)) return;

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
      startCompRotate(e, rotEl.getAttribute('data-inst-id'));
      return;
    }

    // 2. External component card drag-to-position
    const cardEl = e.target.closest('.comp-card-svg');
    const instId = cardEl && cardEl.getAttribute('data-inst-id');
    if (instId) {
      startCompDrag(e, instId);
      return;
    }

    // 3. Otherwise pan the canvas
    e.preventDefault();
    startCanvasPan(svg, e);
  });

  const handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' && state.touchPointers.has(e.pointerId)) {
      state.touchPointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    }
    if (state.pinch) { onPinchMove(); return; }
    if (placementDragId !== null) {
      if (e.pointerId === placementDragId) dragPlacement(clientToSvg(e.clientX, e.clientY));
      return;
    }
    if (state.dragWire) { if (e.pointerId === state.dragWire.pointerId) onWireDragMove(e); return; }
    if (state.dragWireSeg) { if (e.pointerId === state.dragWireSeg.pointerId) onSegmentDragMove(e); return; }
    if (state.rotateComp) { if (e.pointerId === state.rotateComp.pointerId) onCompRotateMove(e); return; }
    if (state.dragComp) { if (e.pointerId === state.dragComp.pointerId) onCompDragMove(e); return; }
    if (!state.panning || e.pointerId !== state.panning.pointerId) return;

    if (!state.panning.moved && Math.hypot(e.clientX - state.panning.startClientX, e.clientY - state.panning.startClientY) > 4) {
      state.panning.moved = true;
      capturePointerSafe(state.panning.pointerId);
    }
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.max(state.panning.startVb.w / rect.width, state.panning.startVb.h / rect.height);
    state.vb.x = state.panning.startVb.x - (e.clientX - state.panning.startClientX) * scale;
    state.vb.y = state.panning.startVb.y - (e.clientY - state.panning.startClientY) * scale;
    applyViewBox();
  };

  const handlePointerUp = (e: PointerEvent | null): void => {
    if (e && state.touchPointers.has(e.pointerId)) {
      state.touchPointers.delete(e.pointerId);
    }

    if (state.pinch) {
      if (state.touchPointers.size < 2) {
        state.pinch = null;
        refreshTouchHitSizes(); // #86: zoom end
        state.suppressClick = true;
        setTimeout(() => { state.suppressClick = false; }, 100);
        // Smooth hand-off if one finger stays down after pinching
        if (state.touchPointers.size === 1) {
          const [remId, remPt] = state.touchPointers.entries().next().value as [number, { clientX: number; clientY: number }];
          state.panning = {
            pointerId: remId,
            startClientX: remPt.clientX,
            startClientY: remPt.clientY,
            startVb: { ...state.vb },
            moved: true
          };
          svg.classList.add('panning');
        }
      }
      return;
    }

    if (state.dragWire && (!e || e.pointerId === state.dragWire.pointerId)) { onWireDragEnd(); return; }
    if (state.dragWireSeg && (!e || e.pointerId === state.dragWireSeg.pointerId)) { onSegmentDragEnd(); return; }
    if (state.rotateComp && (!e || e.pointerId === state.rotateComp.pointerId)) { onCompRotateEnd(); return; }
    if (state.dragComp && (!e || e.pointerId === state.dragComp.pointerId)) { onCompDragEnd(); return; }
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
      releasePointerSafe(state.panning.pointerId);
      if (state.panning.moved) { state.suppressClick = true; setTimeout(() => { state.suppressClick = false; }, 60); }
      state.panning = null;
      svg.classList.remove('panning');
    }
  };

  const handleWindowBlur = () => {
    state.touchPointers.clear();
    state.pinch = null;
    setHoveredNet(null);
    appBus.emit('tooltip:hide');
    handlePointerUp(null);
    movePlacement(null);
  };

  svg.addEventListener('mouseleave', () => {
    if (state.dragWire || state.dragWireSeg || state.dragComp || state.rotateComp) return;
    setHoveredNet(null);
    appBus.emit('tooltip:hide');
  });

  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerUp);
  window.addEventListener('blur', handleWindowBlur);
  // #86: a resize can cross the 960 px viewport class or change the canvas scale (rotation, split screen)
  window.addEventListener('resize', scheduleTouchHitRefresh);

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
    renderDockedComponentsAndWires();
  });
}
