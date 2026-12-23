// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Select-Mode Pointer Handling: Click Selection (Part / Copper / Graphic), Part Drag & Outline Handle Resize
import type { IntUm, ShieldDocument, ShieldOutlineRectUm } from '../../../types';
import {
  applyHandleDragToRectUm,
  getEditableBaseRectUm,
  snapUm,
  type OutlineResizeHandle
} from '../../../core/shield';
import type { ShieldDrawTransientState } from './interaction-draw';
import { hitTestOutlineHandle } from './outline-handles';
import type { ShieldSessionStore } from './session-store';

export interface ShieldOutlineDrag {
  handle: OutlineResizeHandle;
  origDoc: ShieldDocument;
  origRect: ShieldOutlineRectUm;
  curRect: ShieldOutlineRectUm;
}

export interface ShieldPartDrag {
  partId: string;
  origXUm: IntUm;
  origYUm: IntUm;
  grabOffXUm: IntUm;
  grabOffYUm: IntUm;
  curXUm: IntUm;
  curYUm: IntUm;
}

export interface ShieldSelectTransientState {
  outlineDrag: ShieldOutlineDrag | null;
  partDrag: ShieldPartDrag | null;
}

export interface ShieldSelectCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
}

export function createSelectTransientState(): ShieldSelectTransientState {
  return { outlineDrag: null, partDrag: null };
}

export function resetSelectTransientState(st: ShieldSelectTransientState): void {
  st.outlineDrag = null;
  st.partDrag = null;
}

export function beginOutlineDrag(store: ShieldSessionStore, handle: OutlineResizeHandle, st: ShieldSelectTransientState): void {
  if (!store.doc) return;
  const origRect = getEditableBaseRectUm(store.doc.outline);
  st.outlineDrag = { handle, origDoc: store.doc, origRect, curRect: origRect };
  store.selectedPartId = null;
  store.selectedTraceId = null;
  store.selectedViaId = null;
}

/**
 * Fallback pointer-down handler once no placement / routing / tool / draw handler took the event:
 * outline resize handle first, then part (starts a drag unless locked), copper, and finally graphics.
 */
export function handleSelectPointerDown(
  store: ShieldSessionStore,
  world: { xUm: IntUm; yUm: IntUm },
  screenX: number,
  screenY: number,
  st: ShieldSelectTransientState,
  drawSt: ShieldDrawTransientState,
  cb: ShieldSelectCallbacks
): void {
  const hitOutline = hitTestOutlineHandle(store, screenX, screenY);
  if (hitOutline && store.doc) {
    beginOutlineDrag(store, hitOutline, st);
    cb.drawCanvas();
    return;
  }

  const hitPart = store.hitTestPart(world.xUm, world.yUm);
  if (hitPart) {
    store.selectedPartId = hitPart.id;
    store.selectedTraceId = null;
    store.selectedViaId = null;
    if (!hitPart.locked) {
      st.partDrag = {
        partId: hitPart.id,
        origXUm: hitPart.xUm,
        origYUm: hitPart.yUm,
        grabOffXUm: world.xUm - hitPart.xUm,
        grabOffYUm: world.yUm - hitPart.yUm,
        curXUm: hitPart.xUm,
        curYUm: hitPart.yUm
      };
    }
    cb.refreshPanels();
    return;
  }

  const hitCopper = store.hitTestCopper(world.xUm, world.yUm);
  if (hitCopper) {
    store.selectedPartId = null;
    store.selectedGraphicId = null;
    store.selectedTraceId = hitCopper.kind === 'trace' ? hitCopper.trace.id : null;
    store.selectedViaId = hitCopper.kind === 'via' ? hitCopper.via.id : null;
    cb.refreshPanels();
    return;
  }

  const hitGfx = store.hitTestGraphic(world.xUm, world.yUm);
  store.selectedPartId = null;
  store.selectedTraceId = null;
  store.selectedViaId = null;
  store.selectedGraphicId = hitGfx ? hitGfx.id : null;
  if (hitGfx) {
    drawSt.graphicDrag = { graphicId: hitGfx.id, startXUm: world.xUm, startYUm: world.yUm, dxUm: 0, dyUm: 0 };
  }
  cb.refreshPanels();
}

/** Updates an active outline-resize or part drag; returns true when one consumed the move. */
export function handleSelectDragMove(
  store: ShieldSessionStore,
  world: { xUm: IntUm; yUm: IntUm },
  st: ShieldSelectTransientState,
  cb: ShieldSelectCallbacks,
  hideTooltip: () => void
): boolean {
  const outlineDrag = st.outlineDrag;
  if (outlineDrag && store.board) {
    hideTooltip();
    const snapStep = Math.min(1000, store.gridUm) >= 500 ? 1000 : store.gridUm;
    outlineDrag.curRect = applyHandleDragToRectUm(
      outlineDrag.origRect,
      outlineDrag.handle,
      world.xUm,
      world.yUm,
      snapStep,
      outlineDrag.origDoc,
      store.board
    );
    store.previewOutlineRect(outlineDrag.origDoc, outlineDrag.curRect);
    cb.drawCanvas();
    return true;
  }

  const partDrag = st.partDrag;
  if (partDrag) {
    hideTooltip();
    partDrag.curXUm = snapUm(world.xUm - partDrag.grabOffXUm, store.gridUm);
    partDrag.curYUm = snapUm(world.yUm - partDrag.grabOffYUm, store.gridUm);
    cb.drawCanvas();
    return true;
  }
  return false;
}

/** `pointercancel` or a second finger (#96): everything as before the press, no undo step. Returns whether a drag was running. */
export function cancelSelectDrag(store: ShieldSessionStore, st: ShieldSelectTransientState): boolean {
  const { outlineDrag, partDrag } = st;
  resetSelectTransientState(st);
  if (outlineDrag) store.doc = outlineDrag.origDoc; // the preview already changed the document
  return Boolean(outlineDrag || partDrag);
}

/** Commits (or reverts) an active outline resize, otherwise commits an active part move. */
export function finishSelectDrag(
  store: ShieldSessionStore,
  st: ShieldSelectTransientState,
  cb: ShieldSelectCallbacks
): void {
  if (st.outlineDrag) {
    const od = st.outlineDrag;
    st.outlineDrag = null;
    const changed =
      od.curRect.minX !== od.origRect.minX ||
      od.curRect.minY !== od.origRect.minY ||
      od.curRect.maxX !== od.origRect.maxX ||
      od.curRect.maxY !== od.origRect.maxY;
    if (changed) {
      store.applyOutlineRect(od.curRect, od.origDoc);
    } else {
      store.doc = od.origDoc;
    }
    cb.refreshPanels();
    return;
  }
  if (st.partDrag) {
    const d = st.partDrag;
    st.partDrag = null;
    store.movePart(d.partId, d.origXUm, d.origYUm, d.curXUm, d.curYUm);
    cb.refreshPanels();
  }
}
