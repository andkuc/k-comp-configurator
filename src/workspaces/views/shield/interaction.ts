// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Canvas Pointer & Keyboard Controller (Part Drag, 45° Routing, Via Flip, Hover Net Highlight & Tooltips)
import type { IntUm, ShieldDocument, ShieldOutlineRectUm } from '../../../types';
import {
  applyHandleDragToRectUm,
  formatShieldCoordPair,
  formatShieldCoordValue,
  getEditableBaseRectUm,
  snapUm,
  type OutlineResizeHandle
} from '../../../core/shield';
import {
  commitActiveDrawDraft,
  createDrawTransientState,
  finishDrawDrag,
  handleDrawToolPointerDown,
  handleDrawToolPointerMove,
  handleDrawToolRightClick,
  resetDrawTransientState,
  type ShieldDrawDraft
} from './interaction-draw';
import { dispatchShieldKeyDown } from './interaction-keys';
import {
  createV1bTransientState,
  finishV1bToolDrag,
  handleV1bToolPointerDown,
  handleV1bToolPointerMove,
  resetV1bTransientState,
  resolveShieldHoverTooltip
} from './interaction-tools';
import { getOutlineHandleCursor, hitTestOutlineHandle } from './outline-handles';
import type { ShieldSessionStore, ShieldToolId } from './session-store';

export interface ShieldInteractionState {
  ghostWorldUm: { xUm: IntUm; yUm: IntUm } | null;
  ghostRotationDeg: number;
  draggingPartId: string | null;
  dragPreviewPosUm: { xUm: IntUm; yUm: IntUm } | null;
  activeOutlineHandle: OutlineResizeHandle | null;
  hoveredOutlineHandle: OutlineResizeHandle | null;
  groupBoxUm: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm } | null;
  groupDragDeltaUm: { dxUm: IntUm; dyUm: IntUm } | null;
  activeRulerUm: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm } | null;
  drawDraft: ShieldDrawDraft | null;
  draggingGraphicId: string | null;
  graphicDragDeltaUm: { dxUm: IntUm; dyUm: IntUm } | null;
}

export interface ShieldInteractionCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
  refreshHeader: () => void;
  allowAltGrid: () => boolean;
  canUseTool: (id: ShieldToolId) => boolean;
  focusMetaInput: () => void;
  focusCommandLine?: () => boolean;
  captureCommandLineKey?: (char: string) => boolean;
  getCursorEl: () => HTMLElement | null;
  getTooltipEl: () => HTMLElement | null;
}

export interface ShieldInteractionController {
  readonly state: ShieldInteractionState;
  bindCanvas(canvas: HTMLCanvasElement): void;
  onKeyDown(ev: KeyboardEvent): void;
  onKeyUp(ev: KeyboardEvent): void;
  onWindowBlur(): void;
  resetTransient(): void;
}

export function createShieldInteractionController(
  store: ShieldSessionStore,
  cb: ShieldInteractionCallbacks
): ShieldInteractionController {
  let ghostWorldUm: { xUm: IntUm; yUm: IntUm } | null = null;
  let ghostRotationDeg = 0;
  let hoveredOutlineHandle: OutlineResizeHandle | null = null;
  let outlineDrag: {
    handle: OutlineResizeHandle;
    origDoc: ShieldDocument;
    origRect: ShieldOutlineRectUm;
    curRect: ShieldOutlineRectUm;
  } | null = null;
  let panDrag: {
    startClientX: number;
    startClientY: number;
    startPanXUm: number;
    startPanYUm: number;
    isRightBtn: boolean;
    moved: boolean;
    worldXUm: IntUm;
    worldYUm: IntUm;
  } | null = null;
  let partDrag: {
    partId: string;
    origXUm: IntUm;
    origYUm: IntUm;
    grabOffXUm: IntUm;
    grabOffYUm: IntUm;
    curXUm: IntUm;
    curYUm: IntUm;
  } | null = null;
  const v1b = createV1bTransientState();
  const drawSt = createDrawTransientState();

  const hideTooltip = (): void => {
    const tip = cb.getTooltipEl();
    if (tip) {
      tip.classList.add('hidden');
      tip.textContent = '';
    }
  };

  const showTooltip = (cssX: number, cssY: number, text: string): void => {
    const tip = cb.getTooltipEl();
    if (!tip) return;
    tip.textContent = text;
    tip.style.left = `${Math.round(cssX + 12)}px`;
    tip.style.top = `${Math.round(Math.max(8, cssY - 28))}px`;
    tip.classList.remove('hidden');
  };

  const resetTransient = (): void => {
    ghostWorldUm = null;
    ghostRotationDeg = 0;
    hoveredOutlineHandle = null;
    outlineDrag = null;
    panDrag = null;
    partDrag = null;
    resetV1bTransientState(v1b);
    resetDrawTransientState(drawSt);
    store.hoveredPad = null;
    store.hoveredNetId = null;
    store.hoveredKeepOutLabel = null;
    hideTooltip();
  };

  const bindCanvas = (cv: HTMLCanvasElement): void => {
    cv.addEventListener(
      'wheel',
      (ev) => {
        if (store.viewMode !== '2d') return;
        ev.preventDefault();
        const rect = cv.getBoundingClientRect();
        const cx = ev.clientX - rect.left;
        const cy = ev.clientY - rect.top;
        const before = store.screenToWorldUm(cx, cy);
        const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
        store.viewport.pxPerMm = Math.max(1.2, Math.min(28, store.viewport.pxPerMm * factor));
        store.viewport.panXUm = before.xUm - (cx / store.viewport.pxPerMm) * 1000;
        store.viewport.panYUm = before.yUm - (cy / store.viewport.pxPerMm) * 1000;
        cb.drawCanvas();
      },
      { passive: false }
    );

    cv.addEventListener('pointerdown', (ev) => {
      if (store.openPopover !== 'none') {
        store.openPopover = 'none';
        cb.refreshHeader();
      }
      if (store.viewMode !== '2d') return;
      const rect = cv.getBoundingClientRect();
      const world = store.screenToWorldUm(ev.clientX - rect.left, ev.clientY - rect.top);

      if (ev.button === 1 || ev.button === 2 || (ev.shiftKey && store.toolMode !== 'group')) {
        if (ev.button === 2 && store.placingFootprintId) {
          ghostRotationDeg = (ghostRotationDeg + 90) % 360;
          cb.drawCanvas();
          return;
        }
        if (ev.button === 2 && store.routeDraft) {
          store.toggleKneeMode();
          cb.refreshHeader();
          return;
        }
        if (ev.button === 2 && handleDrawToolRightClick(store, drawSt, cb)) return;
        panDrag = {
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startPanXUm: store.viewport.panXUm,
          startPanYUm: store.viewport.panYUm,
          isRightBtn: ev.button === 2 && !ev.shiftKey,
          moved: false,
          worldXUm: world.xUm,
          worldYUm: world.yUm
        };
        return;
      }

      if (store.placingFootprintId) {
        store.placeNewPart(store.placingFootprintId, world.xUm, world.yUm, ghostRotationDeg);
        store.placingFootprintId = null;
        ghostWorldUm = null;
        ghostRotationDeg = 0;
        cb.refreshPanels();
        return;
      }

      if (store.toolMode === 'route') {
        store.startOrAdvanceRoute(world.xUm, world.yUm);
        cb.refreshPanels();
        cb.refreshHeader();
        return;
      }

      if (store.toolMode === 'via') {
        store.dropViaAndFlipLayer(world.xUm, world.yUm);
        cb.refreshPanels();
        cb.refreshHeader();
        return;
      }

      if (handleV1bToolPointerDown(store, world, ev, v1b, cb)) {
        return;
      }
      if (handleDrawToolPointerDown(store, world, drawSt, cb)) {
        return;
      }

      const hitOutline = hitTestOutlineHandle(store, ev.clientX - rect.left, ev.clientY - rect.top);
      if (hitOutline && store.doc) {
        const origRect = getEditableBaseRectUm(store.doc.outline);
        outlineDrag = { handle: hitOutline, origDoc: store.doc, origRect, curRect: origRect };
        store.selectedPartId = null;
        store.selectedTraceId = null;
        store.selectedViaId = null;
        cb.drawCanvas();
        return;
      }

      const hitPart = store.hitTestPart(world.xUm, world.yUm);
      if (hitPart) {
        store.selectedPartId = hitPart.id;
        store.selectedTraceId = null;
        store.selectedViaId = null;
        if (!hitPart.locked) {
          partDrag = {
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
    });

    cv.addEventListener('dblclick', () => {
      if (commitActiveDrawDraft(store, drawSt, cb)) return;
      if (store.routeDraft) {
        store.routeDraft = null;
        cb.refreshPanels();
      }
    });

    cv.addEventListener('pointermove', (ev) => {
      if (store.viewMode !== '2d') return;
      const rect = cv.getBoundingClientRect();
      const cx = ev.clientX - rect.left;
      const cy = ev.clientY - rect.top;

      if (panDrag) {
        hideTooltip();
        const dx = ev.clientX - panDrag.startClientX;
        const dy = ev.clientY - panDrag.startClientY;
        if (Math.hypot(dx, dy) >= 5) panDrag.moved = true;
        store.viewport.panXUm = panDrag.startPanXUm - (dx / store.viewport.pxPerMm) * 1000;
        store.viewport.panYUm = panDrag.startPanYUm - (dy / store.viewport.pxPerMm) * 1000;
        cb.drawCanvas();
        return;
      }

      const world = store.screenToWorldUm(cx, cy);
      const cursorEl = cb.getCursorEl();
      if (cursorEl) {
        const u = store.gridConfig.unit;
        const relInfo = store.markOriginUm
          ? ` (Δ ${formatShieldCoordValue(world.xUm - store.markOriginUm.xUm, u)}, ${formatShieldCoordValue(world.yUm - store.markOriginUm.yUm, u)})`
          : '';
        const draftInfo = store.routeDraft
          ? ` · ${store.routeDraft.netLabel} (${store.routeDraft.layer})`
          : '';
        cursorEl.textContent = `${formatShieldCoordPair(world.xUm, world.yUm, u)}${relInfo}${draftInfo}`;
      }

      if (handleV1bToolPointerMove(store, world, v1b, cb) || handleDrawToolPointerMove(store, world, drawSt, cb)) {
        hideTooltip();
        return;
      }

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
        return;
      }

      if (partDrag) {
        hideTooltip();
        partDrag.curXUm = snapUm(world.xUm - partDrag.grabOffXUm, store.gridUm);
        partDrag.curYUm = snapUm(world.yUm - partDrag.grabOffYUm, store.gridUm);
        cb.drawCanvas();
        return;
      }

      if (store.placingFootprintId) {
        hideTooltip();
        ghostWorldUm = { xUm: snapUm(world.xUm, store.gridUm), yUm: snapUm(world.yUm, store.gridUm) };
        cb.drawCanvas();
        return;
      }

      if (store.toolMode === 'route' && store.routeDraft) {
        store.updateRouteDraftCursor(world.xUm, world.yUm, true);
        cb.drawCanvas();
        return;
      }

      const hoverRes = resolveShieldHoverTooltip(store, world);
      if (hoverRes.tooltip) showTooltip(cx, cy, hoverRes.tooltip);
      else hideTooltip();

      const nextHandle = hitTestOutlineHandle(store, cx, cy);
      if (nextHandle !== hoveredOutlineHandle) {
        hoveredOutlineHandle = nextHandle;
        cv.style.cursor = getOutlineHandleCursor(nextHandle);
        cb.drawCanvas();
      } else if (hoverRes.changed) {
        cb.drawCanvas();
      }
    });

    const finishDrag = (isLeave = false): void => {
      if (finishV1bToolDrag(store, v1b, cb) || finishDrawDrag(store, drawSt, cb)) return;
      const pd = panDrag;
      panDrag = null;
      if (!isLeave && pd && pd.isRightBtn && !pd.moved && !store.placingFootprintId && !store.routeDraft) {
        if (store.toolMode === 'route') {
          store.toggleKneeMode();
          cb.refreshHeader();
          return;
        }
        const hitPart = store.hitTestPart(pd.worldXUm, pd.worldYUm);
        if (hitPart && !hitPart.locked) {
          store.selectedPartId = hitPart.id;
          store.rotatePart(hitPart.id, 90);
          cb.refreshPanels();
          return;
        }
      }
      if (outlineDrag) {
        const od = outlineDrag;
        outlineDrag = null;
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
      if (partDrag) {
        const d = partDrag;
        partDrag = null;
        store.movePart(d.partId, d.origXUm, d.origYUm, d.curXUm, d.curYUm);
        cb.refreshPanels();
      }
    };
    cv.addEventListener('pointerup', () => finishDrag(false));
    cv.addEventListener('pointerleave', () => {
      finishDrag(true);
      hideTooltip();
      if (store.hoveredNetId) {
        store.hoveredNetId = null;
        cb.drawCanvas();
      }
    });
    cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    dispatchShieldKeyDown(ev, {
      store,
      drawSt,
      getGhostRotationDeg: () => ghostRotationDeg,
      setGhostRotationDeg: (deg) => { ghostRotationDeg = deg; },
      clearGhostWorld: () => { ghostWorldUm = null; },
      ...cb
    });
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key === 'Alt' && store.altGridActive) {
      store.altGridActive = false;
      cb.refreshHeader();
    }
  };

  const onWindowBlur = (): void => {
    if (store.altGridActive) {
      store.altGridActive = false;
      cb.refreshHeader();
    }
  };

  return {
    get state(): ShieldInteractionState {
      return {
        ghostWorldUm,
        ghostRotationDeg,
        draggingPartId: partDrag?.partId || null,
        dragPreviewPosUm: partDrag ? { xUm: partDrag.curXUm, yUm: partDrag.curYUm } : null,
        activeOutlineHandle: outlineDrag?.handle || null,
        hoveredOutlineHandle,
        groupBoxUm: v1b.groupBox,
        groupDragDeltaUm: v1b.groupDrag ? { dxUm: v1b.groupDrag.dxUm, dyUm: v1b.groupDrag.dyUm } : null,
        activeRulerUm: v1b.rulerDrag,
        drawDraft: drawSt.draft,
        draggingGraphicId: drawSt.graphicDrag?.graphicId || null,
        graphicDragDeltaUm: drawSt.graphicDrag ? { dxUm: drawSt.graphicDrag.dxUm, dyUm: drawSt.graphicDrag.dyUm } : null
      };
    },
    bindCanvas,
    onKeyDown,
    onKeyUp,
    onWindowBlur,
    resetTransient
  };
}
