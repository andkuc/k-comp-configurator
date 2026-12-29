// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Canvas Pointer & Keyboard Controller (Part Drag, 45° Routing, Via Flip, Hover Net Highlight & Tooltips)
import type { IntUm } from '../../../types';
import { html, type HtmlValue } from '../../../core/html';
import {
  formatShieldCoordPair,
  formatShieldCoordValue,
  snapUm,
  type OutlineResizeHandle
} from '../../../core/shield';
import { setHtml } from '../../../ui/markup';
import {
  cancelDrawDrag,
  commitActiveDrawDraft,
  createDrawTransientState,
  finishDrawDrag,
  handleDrawToolPointerDown,
  handleDrawToolPointerMove,
  handleDrawToolRightClick,
  resetDrawTransientState,
  type ShieldDrawDraft,
  type ShieldDrawTransientState
} from './interaction-draw';
import { dispatchShieldKeyDown } from './interaction-keys';
import {
  cancelSelectDrag,
  createSelectTransientState,
  finishSelectDrag,
  handleSelectDragMove,
  handleSelectPointerDown,
  resetSelectTransientState,
  type ShieldSelectTransientState
} from './interaction-select';
import {
  cancelV1bToolDrag,
  createV1bTransientState,
  finishV1bToolDrag,
  handleV1bToolPointerDown,
  handleV1bToolPointerMove,
  resetV1bTransientState,
  resolveShieldHoverTooltip,
  type ShieldToolPress,
  type ShieldV1bTransientState
} from './interaction-tools';
import { getOutlineHandleCursor, hitTestOutlineHandle } from './outline-handles';
import type { AStarPreviewState, ShieldSessionStore, ShieldToolId } from './session-store';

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
  /** Toggles the mirrored solder-side view (#73, `Shift+B`). */
  toggleViewFromBelow?: () => void;
  getCursorEl: () => HTMLElement | null;
  getTooltipEl: () => HTMLElement | null;
}

type WorldPoint = { xUm: IntUm; yUm: IntUm };

/** Running drags and open drafts. The touch host (#96) starts them itself, move / drop / cancel work the same for both. */
export interface ShieldTransientStates {
  readonly select: ShieldSelectTransientState;
  readonly tools: ShieldV1bTransientState;
  readonly draw: ShieldDrawTransientState;
}

export interface ShieldInteractionController {
  readonly state: ShieldInteractionState;
  readonly transient: ShieldTransientStates;
  /** A click of the active tool or placement; `false` in select mode, where a press selects. */
  clickTool(world: WorldPoint, press: ShieldToolPress): boolean;
  /** Preview at a point: running drag, open draft, placement ghost; `false` when there is none. */
  moveTool(world: WorldPoint): boolean;
  /** Ends the running drag: commit. */
  dropDrag(): void;
  /** `pointercancel` or a second finger: the running drag leaves no trace, neither an undo step nor a draft (#96). */
  cancelDrag(): void;
  showCursor(world: WorldPoint): void;
  showTooltip(cssX: number, cssY: number, content: HtmlValue): void;
  hideTooltip(): void;
  rotateGhost(): void;
  hideGhost(): void;
  /** Highlights the outline frame and its size, `null` for none. */
  setHoveredOutline(handle: OutlineResizeHandle | null): void;
  bindCanvas(canvas: HTMLCanvasElement): void;
  onKeyDown(ev: KeyboardEvent): void;
  onKeyUp(ev: KeyboardEvent): void;
  /** Any press in the page, before its own listeners: a clicked button may keep the focus, but the next key is for the board. */
  onPointerDown(): void;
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
  /** The A* preview that was shown, or `null`, when Tab last moved the focus; `undefined` after a press (#138). */
  let tabbedAt: AStarPreviewState | null | undefined;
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
  const sel = createSelectTransientState();
  const v1b = createV1bTransientState();
  const drawSt = createDrawTransientState();

  const hideTooltip = (): void => {
    const tip = cb.getTooltipEl();
    if (tip) {
      tip.classList.add('hidden');
      tip.textContent = '';
    }
  };

  const showTooltip = (cssX: number, cssY: number, content: HtmlValue): void => {
    const tip = cb.getTooltipEl();
    if (!tip) return;
    setHtml(tip, html`${content}`);
    tip.style.left = `${Math.round(cssX + 12)}px`;
    tip.style.top = `${Math.round(Math.max(8, cssY - 28))}px`;
    tip.classList.remove('hidden');
  };

  const resetTransient = (): void => {
    ghostWorldUm = null;
    ghostRotationDeg = 0;
    hoveredOutlineHandle = null;
    resetSelectTransientState(sel);
    panDrag = null;
    resetV1bTransientState(v1b);
    resetDrawTransientState(drawSt);
    store.hoveredPad = null;
    store.hoveredNetId = null;
    store.hoveredKeepOutLabel = null;
    hideTooltip();
  };

  const rotateGhost = (): void => {
    ghostRotationDeg = (ghostRotationDeg + store.screenRotationDeg(90) + 360) % 360;
    cb.drawCanvas();
  };

  const clickTool = (world: WorldPoint, press: ShieldToolPress): boolean => {
    if (store.placingFootprintId) {
      store.placeNewPart(store.placingFootprintId, world.xUm, world.yUm, ghostRotationDeg);
      store.placingFootprintId = null;
      ghostWorldUm = null;
      ghostRotationDeg = 0;
      cb.refreshPanels();
      return true;
    }
    if (store.toolMode === 'route' || store.toolMode === 'via') {
      if (store.toolMode === 'route') store.startOrAdvanceRoute(world.xUm, world.yUm);
      else store.dropViaAndFlipLayer(world.xUm, world.yUm);
      cb.refreshPanels();
      cb.refreshHeader();
      return true;
    }
    return handleV1bToolPointerDown(store, world, press, v1b, cb) || handleDrawToolPointerDown(store, world, drawSt, cb);
  };

  const moveTool = (world: WorldPoint): boolean => {
    if (handleV1bToolPointerMove(store, world, v1b, cb) || handleDrawToolPointerMove(store, world, drawSt, cb)) {
      hideTooltip();
      return true;
    }
    if (handleSelectDragMove(store, world, sel, cb, hideTooltip)) return true;
    if (store.placingFootprintId) {
      hideTooltip();
      ghostWorldUm = { xUm: snapUm(world.xUm, store.gridUm), yUm: snapUm(world.yUm, store.gridUm) };
      cb.drawCanvas();
      return true;
    }
    if (store.toolMode === 'route' && store.routeDraft) {
      store.updateRouteDraftCursor(world.xUm, world.yUm, true);
      cb.drawCanvas();
      return true;
    }
    return false;
  };

  const dropDrag = (): void => {
    if (finishV1bToolDrag(store, v1b, cb) || finishDrawDrag(store, drawSt, cb)) return;
    finishSelectDrag(store, sel, cb);
  };

  const cancelDrag = (): void => {
    panDrag = null;
    const cancelled = [cancelV1bToolDrag(v1b), cancelDrawDrag(drawSt), cancelSelectDrag(store, sel)];
    if (cancelled.includes(true)) cb.drawCanvas();
  };

  const showCursor = (world: WorldPoint): void => {
    const cursorEl = cb.getCursorEl();
    if (!cursorEl) return;
    const u = store.unit;
    const relInfo = store.markOriginUm
      ? ` (Δ ${formatShieldCoordValue(world.xUm - store.markOriginUm.xUm, u)}, ${formatShieldCoordValue(world.yUm - store.markOriginUm.yUm, u)})`
      : '';
    const draftInfo = store.routeDraft
      ? ` · ${store.routeDraft.netLabel} (${store.routeDraft.layer})`
      : '';
    cursorEl.textContent = `${formatShieldCoordPair(world.xUm, world.yUm, u)}${relInfo}${draftInfo}`;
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
        store.zoomAt(cx, cy, ev.deltaY < 0 ? 1.15 : 1 / 1.15);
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
          rotateGhost();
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

      if (clickTool(world, ev)) return;
      handleSelectPointerDown(store, world, ev.clientX - rect.left, ev.clientY - rect.top, sel, drawSt, cb);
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
      showCursor(world);
      if (moveTool(world)) return;

      const hoverRes = resolveShieldHoverTooltip(store, world);
      if (hoverRes.tooltip) showTooltip(cx, cy, hoverRes.tooltip);
      else hideTooltip();

      const nextHandle = hitTestOutlineHandle(store, cx, cy);
      if (nextHandle !== hoveredOutlineHandle) {
        hoveredOutlineHandle = nextHandle;
        cv.style.cursor = getOutlineHandleCursor(nextHandle, store.viewFromBelow);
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
          store.selectPart(hitPart.id);
          store.rotatePart(hitPart.id, store.screenRotationDeg(90));
          cb.refreshPanels();
          return;
        }
      }
      finishSelectDrag(store, sel, cb);
    };
    cv.addEventListener('pointerup', () => finishDrag(false));
    // The browser sends `pointerleave` right after it, which commits: whatever was dragged has to be back by then (#96)
    cv.addEventListener('pointercancel', cancelDrag);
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
    if (ev.key === 'Tab') tabbedAt = store.astarPreview;
    dispatchShieldKeyDown(ev, {
      store,
      drawSt,
      getGhostRotationDeg: () => ghostRotationDeg,
      setGhostRotationDeg: (deg) => { ghostRotationDeg = deg; },
      clearGhostWorld: () => { ghostWorldUm = null; },
      isTabbedTo: () => tabbedAt === store.astarPreview,
      ...cb
    });
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key === 'Alt' && store.altGridActive) {
      store.altGridActive = false;
      cb.refreshHeader();
    }
  };

  const onPointerDown = (): void => { tabbedAt = undefined; };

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
        draggingPartId: sel.partDrag?.partId || null,
        dragPreviewPosUm: sel.partDrag ? { xUm: sel.partDrag.curXUm, yUm: sel.partDrag.curYUm } : null,
        activeOutlineHandle: sel.outlineDrag?.handle || null,
        hoveredOutlineHandle,
        groupBoxUm: v1b.groupBox,
        groupDragDeltaUm: v1b.groupDrag ? { dxUm: v1b.groupDrag.dxUm, dyUm: v1b.groupDrag.dyUm } : null,
        activeRulerUm: v1b.rulerDrag,
        drawDraft: drawSt.draft,
        draggingGraphicId: drawSt.graphicDrag?.graphicId || null,
        graphicDragDeltaUm: drawSt.graphicDrag ? { dxUm: drawSt.graphicDrag.dxUm, dyUm: drawSt.graphicDrag.dyUm } : null
      };
    },
    transient: { select: sel, tools: v1b, draw: drawSt },
    clickTool,
    moveTool,
    dropDrag,
    cancelDrag,
    showCursor,
    showTooltip,
    hideTooltip,
    rotateGhost,
    hideGhost: () => { ghostWorldUm = null; },
    setHoveredOutline: (handle) => { hoveredOutlineHandle = handle; },
    bindCanvas,
    onKeyDown,
    onKeyUp,
    onPointerDown,
    onWindowBlur,
    resetTransient
  };
}
