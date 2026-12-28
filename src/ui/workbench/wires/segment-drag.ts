// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Orthogonal (Manhattan) Wire Segment Dragging & Per-Wire Auto-Route Reset
import { GRID_SNAP } from '../../../core/constants';
import { state } from '../../../core/state';
import { $, showToast } from '../../dom-utils';
import { getCompDef, getDisplayLabel } from '../../../core/hardware';
import {
  dragOrthoSegment,
  extractInteriorWaypoints,
  roundedOrthoPath,
  type Point2D,
  type SegmentAxis
} from '../../../core/routing';
import { t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { setWirePath } from '../../../store/project';
import type { DragHandlers } from '../../input/drags';
import { capturePointerSafe, clientToSvg, releasePointerSafe } from '../shared';
import { setHoveredNet } from './net-highlight';
import type { WireSegmentDragState } from './types';

const WIRE_SEG_GRID = GRID_SNAP / 2; // 6 px fine wire grid (half of 12 px card grid)

export interface SegmentDragStartMeta {
  instanceId: string;
  compPinId: string;
  segIdx: number;
  axis: SegmentAxis;
  basePts: Point2D[];
  wireEl: SVGPathElement | null;
  haloEl: SVGPathElement | null;
}

/** Presses a segment; the route changes with the first move the drag controller passes on. */
export function startSegmentDrag(ev: PointerEvent, meta: SegmentDragStartMeta): DragHandlers {
  const dragState: WireSegmentDragState = {
    instanceId: meta.instanceId,
    compPinId: meta.compPinId,
    pointerId: ev.pointerId,
    segIdx: meta.segIdx,
    axis: meta.axis,
    basePts: meta.basePts.map((p) => ({ x: p.x, y: p.y })),
    latestPts: meta.basePts.map((p) => ({ x: p.x, y: p.y })),
    moved: false,
    wireEl: meta.wireEl,
    haloEl: meta.haloEl
  };
  state.dragWireSeg = dragState;
  return { move: onSegmentDragMove, drop: onSegmentDragEnd, cancel: cancelSegmentDrag };
}

function onSegmentDragMove(ev: PointerEvent): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;

  if (!ds.moved) {
    ds.moved = true;
    appBus.emit('tooltip:hide');
    setHoveredNet(null);
    const pf = $('#pinFlagsLayer') as SVGGElement | null;
    if (pf) pf.innerHTML = '';
    capturePointerSafe(ds.pointerId);
    const svg = $('#masterSvg') as SVGSVGElement | null;
    if (svg) {
      svg.classList.add(ds.axis === 'h' ? 'wire-seg-dragging-h' : 'wire-seg-dragging-v');
    }
  }

  const cursor = clientToSvg(ev.clientX, ev.clientY);
  let targetCoord = ds.axis === 'h' ? cursor.y : cursor.x;
  if (state.snapToGrid && !ev.altKey) {
    targetCoord = Math.round(targetCoord / WIRE_SEG_GRID) * WIRE_SEG_GRID;
  }

  const nextPts = dragOrthoSegment(ds.basePts, ds.segIdx, ds.axis, targetCoord);
  ds.latestPts = nextPts;
  const d = roundedOrthoPath(nextPts, 7);
  if (ds.wireEl) ds.wireEl.setAttribute('d', d);
  if (ds.haloEl) ds.haloEl.setAttribute('d', d);
}

function onSegmentDragEnd(): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;
  state.dragWireSeg = null;

  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (svg) {
    svg.classList.remove('wire-seg-dragging-h', 'wire-seg-dragging-v');
  }
  if (!ds.moved) return;

  releasePointerSafe(ds.pointerId);
  state.suppressClick = true;
  setTimeout(() => { state.suppressClick = false; }, 60);
  // The drag only moved the line on the canvas so far: the project gets the path here (#86, #54)
  const changed = setWirePath(ds.instanceId, ds.compPinId, extractInteriorWaypoints(ds.latestPts));
  if (!changed) appBus.emit('workspace:recompute');
}

/** Drops a running segment drag without committing it (#86: a second finger starts a pinch); the route stays. */
function cancelSegmentDrag(): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;
  state.dragWireSeg = null;
  releasePointerSafe(ds.pointerId);
  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (svg) svg.classList.remove('wire-seg-dragging-h', 'wire-seg-dragging-v');
  if (ds.moved) appBus.emit('workspace:recompute');
}

export function resetWireWaypoints(instanceId: string, compPinId: string): boolean {
  if (!setWirePath(instanceId, compPinId, [])) return false;
  const def = getCompDef(state.active.find((i) => i.instanceId === instanceId)?.compId ?? '');
  showToast(t('toast.wireRouteReset', { comp: def ? getDisplayLabel(def) : '', pin: compPinId }));
  return true;
}
