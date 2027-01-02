// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Plotter Pointer Input (#94, MF-26): hover cursor and 2-point measuring with the mouse; on touch a drag measures and a
// tap pins the cursor. `.dev-plotter-canvas` declares `touch-action: pan-y`, so a vertical swipe still scrolls the page
// (the browser then sends `pointercancel`) and a horizontal one ends up here.
import { createGestureMachine, pointerKind } from '../../../../ui/input/gestures';
import { releasePointer } from '../../../../ui/input/pointer-capture';
import { PLOT_CANVAS_PAD, type PlotterRuntimeState } from './plotter-math';

/** A mouse press that ends closer than this to its start (px) is a click: it clears the measurement. */
const CLICK_SLOP_PX = 6;

export function bindPlotterPointerEvents(
  canvas: HTMLCanvasElement | null,
  state: PlotterRuntimeState,
  onRedraw: () => void
): void {
  if (!canvas) return;
  const gestures = createGestureMachine();
  /** Measurement before the running touch press; a second finger or the browser taking over brings it back. */
  let before: PlotterRuntimeState['activeMeasure'] = null;
  /** After a second finger the remaining one does nothing until all are up. */
  let multiTouch = false;
  /** A pen above the screen moves the cursor like a mouse. */
  let penHovers = false;

  const localXOf = (ev: PointerEvent): number => ev.clientX - canvas.getBoundingClientRect().left;
  const plotWidth = (): number =>
    Math.max(10, canvas.getBoundingClientRect().width - PLOT_CANVAS_PAD.left - PLOT_CANVAS_PAD.right);
  const ratioAt = (localX: number): number => Math.max(0, Math.min(1, (localX - PLOT_CANVAS_PAD.left) / plotWidth()));
  const inPlot = (localX: number): boolean =>
    localX >= PLOT_CANVAS_PAD.left && localX <= PLOT_CANVAS_PAD.left + plotWidth();

  function startMeasure(localX: number): void {
    state.draggingMeasure = true;
    state.dragStartX = localX;
    state.activeMeasure = { x1Ratio: ratioAt(localX), x2Ratio: ratioAt(localX) };
  }
  function extendMeasure(localX: number): void {
    state.activeMeasure = { x1Ratio: ratioAt(state.dragStartX), x2Ratio: ratioAt(localX) };
  }

  function cancelTouch(): void {
    if (state.draggingMeasure) state.activeMeasure = before;
    state.draggingMeasure = false;
  }

  function onTouchDown(ev: PointerEvent): void {
    penHovers = false;
    if (gestures.addContact(ev) > 1) {
      gestures.beginPinch();
      multiTouch = true;
      cancelTouch();
      onRedraw();
      return;
    }
    multiTouch = false;
    if (!inPlot(localXOf(ev))) return;
    before = state.activeMeasure;
    gestures.press(ev);
    canvas!.setPointerCapture?.(ev.pointerId);
  }

  function onTouchMove(ev: PointerEvent): void {
    gestures.moveContact(ev);
    const move = multiTouch ? null : gestures.movePress(ev);
    if (!move?.dragging) return;
    const localX = localXOf(ev);
    if (state.analysisMode !== 'time') {
      state.hoverLocalX = localX;
    } else {
      if (move.dragStarted) startMeasure(localX - move.dx);
      if (state.draggingMeasure) extendMeasure(localX);
    }
    onRedraw();
  }

  function onTouchUp(ev: PointerEvent): void {
    gestures.liftContact(ev);
    const end = gestures.releasePress(ev);
    if (multiTouch || !end) return;
    state.draggingMeasure = false;
    if (end.kind === 'tap') {
      const localX = localXOf(ev);
      const pinned = state.hoverLocalX;
      if (state.activeMeasure) state.activeMeasure = null;
      else state.hoverLocalX = pinned !== null && Math.abs(localX - pinned) <= gestures.thresholds.tapSlopPx ? null : localX;
    } else if (end.kind === 'drag' && state.analysisMode === 'time') {
      state.hoverLocalX = null;
    }
    onRedraw();
  }

  function onTouchCancel(ev: PointerEvent): void {
    gestures.liftContact(ev);
    gestures.releasePress(ev);
    if (multiTouch) return;
    cancelTouch();
    onRedraw();
  }

  const isMouse = (ev: PointerEvent): boolean => pointerKind(ev.pointerType) === 'mouse';

  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    if (!isMouse(ev)) {
      onTouchDown(ev);
      return;
    }
    if (state.analysisMode !== 'time' || ev.button !== 0) return;
    const localX = localXOf(ev);
    if (!inPlot(localX)) return;
    startMeasure(localX);
    canvas.setPointerCapture?.(ev.pointerId);
    onRedraw();
  });

  canvas.addEventListener('pointermove', (ev: PointerEvent) => {
    penHovers = ev.pointerType === 'pen' && ev.buttons === 0;
    if (!isMouse(ev) && !penHovers) {
      onTouchMove(ev);
      return;
    }
    const localX = localXOf(ev);
    state.hoverLocalX = localX;
    if (state.draggingMeasure && state.analysisMode === 'time') extendMeasure(localX);
    onRedraw();
  });

  const finishMouseDrag = (ev: PointerEvent): void => {
    if (!state.draggingMeasure) return;
    state.draggingMeasure = false;
    releasePointer(canvas, ev.pointerId);
    if (Math.abs(localXOf(ev) - state.dragStartX) < CLICK_SLOP_PX) state.activeMeasure = null;
    onRedraw();
  };

  canvas.addEventListener('pointerup', (ev: PointerEvent) => {
    if (isMouse(ev)) finishMouseDrag(ev);
    else onTouchUp(ev);
  });
  canvas.addEventListener('pointercancel', (ev: PointerEvent) => {
    if (isMouse(ev)) finishMouseDrag(ev);
    else onTouchCancel(ev);
  });

  canvas.addEventListener('pointerleave', (ev: PointerEvent) => {
    // Lifting the finger also "leaves"; the pinned cursor stays.
    if (!(isMouse(ev) || penHovers) || state.draggingMeasure || state.hoverLocalX === null) return;
    state.hoverLocalX = null;
    onRedraw();
  });
}
