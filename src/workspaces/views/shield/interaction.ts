// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Canvas Pointer & Keyboard Controller (Part Drag, 45° Routing, Via Flip, Hover Net Highlight & Tooltips)
import type { IntUm, ShieldDocument, ShieldOutlineRectUm } from '../../../types';
import {
  applyHandleDragToRectUm,
  getEditableBaseRectUm,
  mmToUm,
  snapUm,
  umToMm,
  type OutlineResizeHandle
} from '../../../core/shield';
import { formatKeepOutLabel } from './canvas-renderer';
import { getOutlineHandleCursor, hitTestOutlineHandle } from './outline-handles';
import type { ShieldSessionStore } from './session-store';

export interface ShieldInteractionState {
  ghostWorldUm: { xUm: IntUm; yUm: IntUm } | null;
  ghostRotationDeg: number;
  draggingPartId: string | null;
  dragPreviewPosUm: { xUm: IntUm; yUm: IntUm } | null;
  activeOutlineHandle: OutlineResizeHandle | null;
  hoveredOutlineHandle: OutlineResizeHandle | null;
}

export interface ShieldInteractionCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
  refreshHeader: () => void;
  getCursorEl: () => HTMLElement | null;
  getTooltipEl: () => HTMLElement | null;
}

export interface ShieldInteractionController {
  readonly state: ShieldInteractionState;
  bindCanvas(canvas: HTMLCanvasElement): void;
  onKeyDown(ev: KeyboardEvent): void;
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
      if (store.viewMode !== '2d') return;
      const rect = cv.getBoundingClientRect();
      const world = store.screenToWorldUm(ev.clientX - rect.left, ev.clientY - rect.top);

      if (ev.button === 1 || ev.button === 2 || ev.shiftKey) {
        if (ev.button === 2 && store.placingFootprintId) {
          ghostRotationDeg = (ghostRotationDeg + 90) % 360;
          cb.drawCanvas();
          return;
        }
        if (ev.button === 2 && store.routeDraft) {
          store.routeDraft = null;
          cb.refreshPanels();
          return;
        }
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
      store.selectedPartId = null;
      store.selectedTraceId = hitCopper?.kind === 'trace' ? hitCopper.trace.id : null;
      store.selectedViaId = hitCopper?.kind === 'via' ? hitCopper.via.id : null;
      cb.refreshPanels();
    });

    cv.addEventListener('dblclick', () => {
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
        const draftInfo = store.routeDraft
          ? ` · ${store.routeDraft.netLabel} (${store.routeDraft.layer})`
          : '';
        cursorEl.textContent = `X ${umToMm(world.xUm).toFixed(2)} · Y ${umToMm(world.yUm).toFixed(2)} mm${draftInfo}`;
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

      // Hover pad -> live net highlight + informative tooltip
      const prevNet = store.hoveredNetId;
      const prevPart = store.hoveredPartId;
      const hitPad = store.hitTestPad(world.xUm, world.yUm);
      if (hitPad) {
        store.hoveredPad = hitPad;
        store.hoveredNetId = hitPad.netId || null;
        const netLbl = hitPad.netId
          ? store.doc?.nets.find((n) => n.id === hitPad.netId)?.label || hitPad.netId.replace(/^NET_/, '')
          : 'Unconnected';
        const padTag = hitPad.padName || hitPad.padId;
        showTooltip(cx, cy, `${hitPad.refDes} · Pin ${padTag} → ${netLbl}`);
      } else {
        store.hoveredPad = null;
        const hitCopper = store.hitTestCopper(world.xUm, world.yUm);
        if (hitCopper) {
          const nid = hitCopper.kind === 'trace' ? hitCopper.trace.netId : hitCopper.via.netId;
          store.hoveredNetId = nid;
          const netLbl = store.doc?.nets.find((n) => n.id === nid)?.label || nid.replace(/^NET_/, '');
          const detail =
            hitCopper.kind === 'trace'
              ? `${hitCopper.trace.layer} · ${(hitCopper.trace.widthUm / 1000).toFixed(2)} mm`
              : 'Via';
          showTooltip(cx, cy, `${netLbl} (${detail})`);
        } else {
          store.hoveredNetId = null;
          // Check keep-out hover hint
          const ko = store.showKeepOuts && store.canvasStyle === 'cad'
            ? (store.board?.mechanical?.keepOutZones || []).find(
                (z) =>
                  world.xUm >= mmToUm(z.xMm) &&
                  world.xUm <= mmToUm(z.xMm + z.widthMm) &&
                  world.yUm >= mmToUm(z.yMm) &&
                  world.yUm <= mmToUm(z.yMm + z.heightMm)
              )
            : null;
          if (ko) {
            showTooltip(cx, cy, `Keep-Out: ${formatKeepOutLabel(ko.id)}`);
          } else {
            hideTooltip();
          }
        }
      }

      const nextHandle = hitTestOutlineHandle(store, cx, cy);
      if (nextHandle !== hoveredOutlineHandle) {
        hoveredOutlineHandle = nextHandle;
        cv.style.cursor = getOutlineHandleCursor(nextHandle);
        cb.drawCanvas();
      }

      const hover = store.hitTestPart(world.xUm, world.yUm);
      store.hoveredPartId = hover ? hover.id : null;
      if (store.hoveredNetId !== prevNet || store.hoveredPartId !== prevPart) {
        cb.drawCanvas();
      }
    });

    const finishDrag = (isLeave = false): void => {
      const pd = panDrag;
      panDrag = null;
      if (!isLeave && pd && pd.isRightBtn && !pd.moved && !store.placingFootprintId && !store.routeDraft) {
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
    if (!store.doc) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const k = ev.key.toLowerCase();
    if (ev.key === 'Escape') {
      store.placingFootprintId = null;
      ghostWorldUm = null;
      if (store.routeDraft || store.astarPreview) {
        store.cancelDrafts();
      } else if (store.toolMode !== 'select') {
        store.setToolMode('select');
      }
      cb.refreshPanels();
      cb.refreshHeader();
    } else if (ev.key === 'Enter' && store.astarPreview) {
      ev.preventDefault();
      store.acceptAStarPreview();
      cb.refreshPanels();
      cb.refreshHeader();
    } else if ((ev.key === ' ' || ev.key === '/') && store.routeDraft) {
      ev.preventDefault();
      store.toggleKneeMode();
      cb.drawCanvas();
    } else if (k === 'w' && !ev.ctrlKey && !ev.metaKey) {
      const nextMode = store.toolMode === 'route' ? 'select' : 'route';
      if (nextMode === 'route') store.setPhase('route');
      store.setToolMode(nextMode);
      cb.refreshPanels();
      cb.refreshHeader();
    } else if (k === 'v' && !ev.ctrlKey && !ev.metaKey) {
      store.dropViaAndFlipLayer();
      cb.refreshPanels();
      cb.refreshHeader();
    } else if (k === 'r' && !ev.ctrlKey && !ev.metaKey) {
      if (store.placingFootprintId) {
        ghostRotationDeg = (ghostRotationDeg + 90) % 360;
        cb.drawCanvas();
      } else {
        store.rotateSelected(90);
        cb.refreshPanels();
      }
    } else if (k === 'f' && !ev.ctrlKey && !ev.metaKey) {
      store.flipSelectedSide();
      cb.refreshPanels();
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      store.deleteSelected();
      cb.refreshPanels();
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) store.redo();
      else store.undo();
      cb.refreshPanels();
      cb.refreshHeader();
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
      ev.preventDefault();
      store.redo();
      cb.refreshPanels();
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
        hoveredOutlineHandle
      };
    },
    bindCanvas,
    onKeyDown,
    resetTransient
  };
}
