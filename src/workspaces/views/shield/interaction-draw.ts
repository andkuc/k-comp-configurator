// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Pointer & Keyboard Controller for the 6 v2 Drawing Tools (Polygon, Wire, Arc, Circle, Text, SVG/Logo)
import type { IntUm, PointUm } from '../../../types';
import {
  build45PolylineUm,
  distPointsUm,
  snapUm,
  solveArcFrom3PointsUm
} from '../../../core/shield';
import { isDrawTool } from './session-graphics';
import type { ShieldSessionStore, ShieldToolId } from './session-store';

export type ShieldDrawDraft =
  | { readonly kind: 'polygon'; readonly points: ReadonlyArray<PointUm>; readonly cursor: PointUm }
  | { readonly kind: 'wire'; readonly points: ReadonlyArray<PointUm>; readonly cursor: PointUm }
  | { readonly kind: 'arc'; readonly mode: '3-point' | 'center-angle'; readonly anchors: ReadonlyArray<PointUm>; readonly cursor: PointUm }
  | { readonly kind: 'circle'; readonly center: PointUm; readonly cursor: PointUm }
  | { readonly kind: 'place-ghost'; readonly tool: 'text' | 'svg'; readonly cursor: PointUm };

export interface ShieldDrawTransientState {
  draft: ShieldDrawDraft | null;
  graphicDrag: { graphicId: string; startXUm: IntUm; startYUm: IntUm; dxUm: IntUm; dyUm: IntUm } | null;
}

export interface ShieldDrawCallbacks {
  drawCanvas: () => void;
  refreshPanels: () => void;
  refreshHeader: () => void;
  canUseTool: (id: ShieldToolId) => boolean;
}

export function createDrawTransientState(): ShieldDrawTransientState {
  return { draft: null, graphicDrag: null };
}

export function resetDrawTransientState(st: ShieldDrawTransientState): void {
  st.draft = null;
  st.graphicDrag = null;
}

function snapPt(store: ShieldSessionStore, world: PointUm): PointUm {
  return { xUm: snapUm(world.xUm, store.gridUm), yUm: snapUm(world.yUm, store.gridUm) };
}

function appendWireKnee(prev: PointUm, next: PointUm, store: ShieldSessionStore): PointUm[] {
  const segs = build45PolylineUm(prev.xUm, prev.yUm, next.xUm, next.yUm, store.kneeMode);
  return segs.slice(1);
}

/** Handles left-click / pointer-down for all 6 v2 drawing tools. Returns `true` if handled. */
export function handleDrawToolPointerDown(
  store: ShieldSessionStore,
  world: PointUm,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  const tool = store.toolMode;
  if (!isDrawTool(tool)) return false;

  const pt = snapPt(store, world);

  if (tool === 'text') {
    store.commitTextTool(pt.xUm, pt.yUm);
    cb.refreshPanels();
    return true;
  }

  if (tool === 'svg') {
    store.commitSvgTool(pt.xUm, pt.yUm);
    cb.refreshPanels();
    return true;
  }

  if (tool === 'circle') {
    if (!st.draft || st.draft.kind !== 'circle') {
      st.draft = { kind: 'circle', center: pt, cursor: pt };
      cb.drawCanvas();
    } else {
      const r = Math.round(distPointsUm(st.draft.center.xUm, st.draft.center.yUm, pt.xUm, pt.yUm));
      if (r >= 100) {
        store.commitCircleTool(st.draft.center.xUm, st.draft.center.yUm, r);
        st.draft = null;
        cb.refreshPanels();
      }
    }
    return true;
  }

  if (tool === 'arc') {
    const mode = store.drawConfig.arcMode;
    if (!st.draft || st.draft.kind !== 'arc' || st.draft.mode !== mode) {
      st.draft = { kind: 'arc', mode, anchors: [pt], cursor: pt };
      cb.drawCanvas();
      return true;
    }
    if (st.draft.anchors.length === 1) {
      if (distPointsUm(st.draft.anchors[0].xUm, st.draft.anchors[0].yUm, pt.xUm, pt.yUm) < 80) return true;
      st.draft = { kind: 'arc', mode, anchors: [st.draft.anchors[0], pt], cursor: pt };
      cb.drawCanvas();
      return true;
    }
    const [a0, a1] = st.draft.anchors;
    if (mode === '3-point') {
      const solved = solveArcFrom3PointsUm(a0, a1, pt);
      if (solved) {
        store.commitArcTool(solved);
        st.draft = null;
        cb.refreshPanels();
      }
    } else {
      const r = Math.round(distPointsUm(a0.xUm, a0.yUm, a1.xUm, a1.yUm));
      const startDeg = ((Math.atan2(a1.yUm - a0.yUm, a1.xUm - a0.xUm) * 180) / Math.PI + 360) % 360;
      const endDeg = ((Math.atan2(pt.yUm - a0.yUm, pt.xUm - a0.xUm) * 180) / Math.PI + 360) % 360;
      if (r >= 80) {
        store.commitArcTool({ cxUm: a0.xUm, cyUm: a0.yUm, radiusUm: r, startAngleDeg: startDeg, endAngleDeg: endDeg, ccw: false });
        st.draft = null;
        cb.refreshPanels();
      }
    }
    return true;
  }

  if (tool === 'polygon') {
    if (!st.draft || st.draft.kind !== 'polygon') {
      st.draft = { kind: 'polygon', points: [pt], cursor: pt };
      cb.drawCanvas();
      return true;
    }
    const pts = st.draft.points;
    const first = pts[0];
    const closeTol = Math.max(450, store.gridUm * 0.75);
    if (pts.length >= 3 && distPointsUm(first.xUm, first.yUm, pt.xUm, pt.yUm) <= closeTol) {
      store.commitPolygonTool(pts);
      st.draft = null;
      cb.refreshPanels();
      return true;
    }
    const last = pts[pts.length - 1];
    if (distPointsUm(last.xUm, last.yUm, pt.xUm, pt.yUm) >= 50) {
      st.draft = { kind: 'polygon', points: [...pts, pt], cursor: pt };
      cb.drawCanvas();
    }
    return true;
  }

  if (tool === 'wire') {
    if (!st.draft || st.draft.kind !== 'wire') {
      st.draft = { kind: 'wire', points: [pt], cursor: pt };
      cb.drawCanvas();
      return true;
    }
    const pts = st.draft.points;
    const first = pts[0];
    const closeTol = Math.max(450, store.gridUm * 0.75);
    if (pts.length >= 3 && distPointsUm(first.xUm, first.yUm, pt.xUm, pt.yUm) <= closeTol) {
      store.commitWireTool(pts, true);
      st.draft = null;
      cb.refreshPanels();
      return true;
    }
    const last = pts[pts.length - 1];
    if (distPointsUm(last.xUm, last.yUm, pt.xUm, pt.yUm) >= 50) {
      const added = appendWireKnee(last, pt, store);
      st.draft = { kind: 'wire', points: [...pts, ...added], cursor: pt };
      cb.drawCanvas();
    }
    return true;
  }

  return false;
}

/** Handles pointer-move rubber-band previews & graphic drags. Returns `true` if handled. */
export function handleDrawToolPointerMove(
  store: ShieldSessionStore,
  world: PointUm,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  if (st.graphicDrag) {
    st.graphicDrag.dxUm = snapUm(world.xUm - st.graphicDrag.startXUm, store.gridUm);
    st.graphicDrag.dyUm = snapUm(world.yUm - st.graphicDrag.startYUm, store.gridUm);
    cb.drawCanvas();
    return true;
  }

  const tool = store.toolMode;
  if (!isDrawTool(tool)) return false;

  const pt = snapPt(store, world);
  if (tool === 'text' || tool === 'svg') {
    st.draft = { kind: 'place-ghost', tool, cursor: pt };
    cb.drawCanvas();
    return true;
  }
  if (st.draft && (st.draft.kind === 'polygon' || st.draft.kind === 'wire' || st.draft.kind === 'arc' || st.draft.kind === 'circle')) {
    st.draft = { ...st.draft, cursor: pt };
    cb.drawCanvas();
    return true;
  }
  return false;
}

/** Finishes graphic drag or double-click / Enter commit of an open Polygon/Wire draft. */
export function finishDrawDrag(
  store: ShieldSessionStore,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  if (!st.graphicDrag) return false;
  const gd = st.graphicDrag;
  st.graphicDrag = null;
  if (gd.dxUm !== 0 || gd.dyUm !== 0) {
    store.moveGraphic(gd.graphicId, gd.dxUm, gd.dyUm);
  }
  cb.refreshPanels();
  return true;
}

/** `pointercancel` or a second finger (#96): the graphic stays put; points already set in a draft stay too. */
export function cancelDrawDrag(st: ShieldDrawTransientState): boolean {
  const active = st.graphicDrag !== null;
  st.graphicDrag = null;
  return active;
}

export function commitActiveDrawDraft(
  store: ShieldSessionStore,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  if (!st.draft) return false;
  if (st.draft.kind === 'polygon' && st.draft.points.length >= 3) {
    store.commitPolygonTool(st.draft.points);
    st.draft = null;
    cb.refreshPanels();
    return true;
  }
  if (st.draft.kind === 'wire' && st.draft.points.length >= 2) {
    store.commitWireTool(st.draft.points, false);
    st.draft = null;
    cb.refreshPanels();
    return true;
  }
  return false;
}

/** Takes back the last point of an open draft, the first one ends it (#96). Returns whether there was a draft. */
export function removeLastDraftPoint(st: ShieldDrawTransientState): boolean {
  const d = st.draft;
  if (!d || d.kind === 'place-ghost') return false;
  if (d.kind === 'arc') st.draft = d.anchors.length > 1 ? { ...d, anchors: d.anchors.slice(0, -1), cursor: d.anchors[d.anchors.length - 2] } : null;
  else if (d.kind === 'circle') st.draft = null;
  else st.draft = d.points.length > 1 ? { ...d, points: d.points.slice(0, -1), cursor: d.points[d.points.length - 2] } : null;
  return true;
}

/** Right-click behavior for v2 tools (toggle knee in Wire, rotate 90° in Text/SVG, pop vertex in Polygon). */
export function handleDrawToolRightClick(
  store: ShieldSessionStore,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  if (store.toolMode === 'wire') {
    store.toggleKneeMode();
    cb.refreshHeader();
    return true;
  }
  if (store.toolMode === 'text') {
    store.drawConfig.textRotationDeg = (store.drawConfig.textRotationDeg + store.screenRotationDeg(90) + 360) % 360;
    cb.refreshHeader();
    return true;
  }
  if (store.toolMode === 'svg') {
    store.drawConfig.svgRotationDeg = (store.drawConfig.svgRotationDeg + store.screenRotationDeg(90) + 360) % 360;
    cb.refreshHeader();
    return true;
  }
  if (store.toolMode === 'polygon' && st.draft?.kind === 'polygon' && st.draft.points.length > 1) {
    st.draft = { ...st.draft, points: st.draft.points.slice(0, -1) };
    cb.drawCanvas();
    return true;
  }
  return false;
}

/** Handles keyboard shortcuts P, L, A, C, T, I (note Shift+L stays Layers popover!). */
export function handleDrawToolShortcut(
  ev: KeyboardEvent,
  store: ShieldSessionStore,
  st: ShieldDrawTransientState,
  cb: ShieldDrawCallbacks
): boolean {
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return false;
  const k = ev.key.toLowerCase();

  if (k === 'r') {
    if (store.toolMode === 'text') {
      store.drawConfig.textRotationDeg = (store.drawConfig.textRotationDeg + store.screenRotationDeg(90) + 360) % 360;
      cb.refreshHeader();
      return true;
    }
    if (store.toolMode === 'svg') {
      store.drawConfig.svgRotationDeg = (store.drawConfig.svgRotationDeg + store.screenRotationDeg(90) + 360) % 360;
      cb.refreshHeader();
      return true;
    }
    if (store.selectedGraphicId) {
      store.rotateGraphic(store.selectedGraphicId, store.screenRotationDeg(store.rotateStepDeg));
      cb.refreshPanels();
      return true;
    }
  }
  if (k === 'f' && store.selectedGraphicId) {
    store.flipGraphic(store.selectedGraphicId);
    cb.refreshPanels();
    return true;
  }

  const map: Partial<Record<string, ShieldToolId>> = {
    p: 'polygon',
    l: 'wire',
    a: 'arc',
    c: 'circle',
    t: 'text',
    i: 'svg'
  };
  const target = map[k];
  if (!target || !cb.canUseTool(target)) return false;

  st.draft = null;
  const next = store.toolMode === target ? 'select' : target;
  store.setToolMode(next);
  store.viewMode = '2d';
  cb.refreshPanels();
  return true;
}
