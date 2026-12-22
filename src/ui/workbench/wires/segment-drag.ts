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

export function startSegmentDrag(ev: PointerEvent, meta: SegmentDragStartMeta): void {
  if (ev.button !== 0 && ev.pointerType !== 'touch') return;
  if (state.dragWire || state.dragComp || state.rotateComp || state.pinch) return;
  ev.stopPropagation();

  const dragState: WireSegmentDragState = {
    instanceId: meta.instanceId,
    compPinId: meta.compPinId,
    pointerId: ev.pointerId,
    segIdx: meta.segIdx,
    axis: meta.axis,
    startClientX: ev.clientX,
    startClientY: ev.clientY,
    basePts: meta.basePts.map((p) => ({ x: p.x, y: p.y })),
    latestPts: meta.basePts.map((p) => ({ x: p.x, y: p.y })),
    moved: false,
    wireEl: meta.wireEl,
    haloEl: meta.haloEl
  };
  state.dragWireSeg = dragState;
}

export function onSegmentDragMove(ev: PointerEvent): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;

  if (!ds.moved) {
    if (Math.hypot(ev.clientX - ds.startClientX, ev.clientY - ds.startClientY) <= 3.5) return;
    ds.moved = true;
    appBus.emit('tooltip:hide');
    setHoveredNet(null);
    const pf = $('#pinFlagsLayer') as SVGGElement | null;
    if (pf) pf.innerHTML = '';
    capturePointerSafe(ds.pointerId);
    const svg = $('#masterSvg') as SVGSVGElement | null;
    if (svg) {
      svg.classList.add('wire-seg-dragging');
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

export function onSegmentDragEnd(): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;
  state.dragWireSeg = null;

  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (svg) {
    svg.classList.remove('wire-seg-dragging', 'wire-seg-dragging-h', 'wire-seg-dragging-v');
  }
  if (!ds.moved) return;

  releasePointerSafe(ds.pointerId);
  // The undo snapshot is taken here, not on the first move (#86): the drag only changed the DOM so far, and a
  // cancelled drag (cancelSegmentDrag) leaves no empty undo step behind.
  appBus.emit('history:push');
  const inst = state.active.find((i) => i.instanceId === ds.instanceId);
  if (inst) {
    const waypoints = extractInteriorWaypoints(ds.latestPts);
    if (!inst.wireWaypoints) inst.wireWaypoints = {};
    if (waypoints.length > 0) {
      inst.wireWaypoints[ds.compPinId] = waypoints;
    } else {
      delete inst.wireWaypoints[ds.compPinId];
    }
  }

  state.suppressClick = true;
  setTimeout(() => { state.suppressClick = false; }, 60);
  appBus.emit('workspace:recompute');
}

/** Drops a running segment drag without committing it (#86: a second finger starts a pinch); the route stays. */
export function cancelSegmentDrag(): void {
  const ds = state.dragWireSeg as WireSegmentDragState | null;
  if (!ds) return;
  state.dragWireSeg = null;
  releasePointerSafe(ds.pointerId);
  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (svg) svg.classList.remove('wire-seg-dragging', 'wire-seg-dragging-h', 'wire-seg-dragging-v');
  if (ds.moved) appBus.emit('workspace:recompute');
}

export function resetWireWaypoints(instanceId: string, compPinId: string): boolean {
  const inst = state.active.find((i) => i.instanceId === instanceId);
  if (!inst || !inst.wireWaypoints || !inst.wireWaypoints[compPinId]) return false;

  appBus.emit('history:push');
  delete inst.wireWaypoints[compPinId];
  const def = getCompDef(inst.compId);
  const compName = def ? getDisplayLabel(def) : inst.compId;
  showToast(t('toast.wireRouteReset', { comp: compName, pin: compPinId }));
  appBus.emit('workspace:recompute');
  return true;
}
