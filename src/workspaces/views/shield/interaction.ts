// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Canvas Pointer & Keyboard Controller (Part Drag, 45° Routing, Via Flip, Knee Toggle & A* Shortcuts)
import type { IntUm } from '../../../types';
import { snapUm, umToMm } from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';

export interface ShieldInteractionState {
  ghostWorldUm: { xUm: IntUm; yUm: IntUm } | null;
  draggingPartId: string | null;
  dragPreviewPosUm: { xUm: IntUm; yUm: IntUm } | null;
}

export interface ShieldInteractionCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
  refreshToolbar: () => void;
  getCursorEl: () => HTMLElement | null;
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
  let panDrag: { startClientX: number; startClientY: number; startPanXUm: number; startPanYUm: number } | null = null;
  let partDrag: {
    partId: string;
    origXUm: IntUm;
    origYUm: IntUm;
    grabOffXUm: IntUm;
    grabOffYUm: IntUm;
    curXUm: IntUm;
    curYUm: IntUm;
  } | null = null;

  const resetTransient = (): void => {
    ghostWorldUm = null;
    panDrag = null;
    partDrag = null;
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
        if (ev.button === 2 && store.routeDraft) {
          store.routeDraft = null;
          cb.refreshPanels();
          return;
        }
        panDrag = {
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startPanXUm: store.viewport.panXUm,
          startPanYUm: store.viewport.panYUm
        };
        return;
      }

      if (store.placingFootprintId) {
        store.placeNewPart(store.placingFootprintId, world.xUm, world.yUm);
        store.placingFootprintId = null;
        ghostWorldUm = null;
        cb.refreshPanels();
        return;
      }

      if (store.toolMode === 'route') {
        store.startOrAdvanceRoute(world.xUm, world.yUm);
        cb.refreshPanels();
        cb.refreshToolbar();
        return;
      }

      if (store.toolMode === 'via') {
        store.dropViaAndFlipLayer(world.xUm, world.yUm);
        cb.refreshPanels();
        cb.refreshToolbar();
        return;
      }

      // Select / Move mode: try discrete part first, then copper trace/via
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
        store.viewport.panXUm = panDrag.startPanXUm - ((ev.clientX - panDrag.startClientX) / store.viewport.pxPerMm) * 1000;
        store.viewport.panYUm = panDrag.startPanYUm - ((ev.clientY - panDrag.startClientY) / store.viewport.pxPerMm) * 1000;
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

      if (partDrag) {
        partDrag.curXUm = snapUm(world.xUm - partDrag.grabOffXUm, store.gridUm);
        partDrag.curYUm = snapUm(world.yUm - partDrag.grabOffYUm, store.gridUm);
        cb.drawCanvas();
        return;
      }

      if (store.placingFootprintId) {
        ghostWorldUm = { xUm: snapUm(world.xUm, store.gridUm), yUm: snapUm(world.yUm, store.gridUm) };
        cb.drawCanvas();
        return;
      }

      if (store.toolMode === 'route' && store.routeDraft) {
        store.updateRouteDraftCursor(world.xUm, world.yUm, true);
        cb.drawCanvas();
        return;
      }

      const hover = store.hitTestPart(world.xUm, world.yUm);
      const nextHover = hover ? hover.id : null;
      if (nextHover !== store.hoveredPartId) {
        store.hoveredPartId = nextHover;
        cb.drawCanvas();
      }
    });

    const finishDrag = (): void => {
      panDrag = null;
      if (partDrag) {
        const d = partDrag;
        partDrag = null;
        store.movePart(d.partId, d.origXUm, d.origYUm, d.curXUm, d.curYUm);
        cb.refreshPanels();
      }
    };
    cv.addEventListener('pointerup', finishDrag);
    cv.addEventListener('pointerleave', finishDrag);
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
      cb.refreshToolbar();
    } else if (ev.key === 'Enter' && store.astarPreview) {
      ev.preventDefault();
      store.acceptAStarPreview();
      cb.refreshPanels();
    } else if ((ev.key === ' ' || ev.key === '/') && store.routeDraft) {
      ev.preventDefault();
      store.toggleKneeMode();
      cb.drawCanvas();
    } else if (k === 'w' && !ev.ctrlKey && !ev.metaKey) {
      store.setToolMode(store.toolMode === 'route' ? 'select' : 'route');
      store.viewMode = '2d';
      cb.refreshPanels();
      cb.refreshToolbar();
    } else if (k === 'v' && !ev.ctrlKey && !ev.metaKey) {
      store.dropViaAndFlipLayer();
      cb.refreshPanels();
      cb.refreshToolbar();
    } else if (k === 'r' && !ev.ctrlKey && !ev.metaKey) {
      store.rotateSelected(90);
      cb.refreshPanels();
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
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
      ev.preventDefault();
      store.redo();
      cb.refreshPanels();
    }
  };

  return {
    get state(): ShieldInteractionState {
      return {
        ghostWorldUm,
        draggingPartId: partDrag?.partId || null,
        dragPreviewPosUm: partDrag ? { xUm: partDrag.curXUm, yUm: partDrag.curYUm } : null
      };
    },
    bindCanvas,
    onKeyDown,
    resetTransient
  };
}
