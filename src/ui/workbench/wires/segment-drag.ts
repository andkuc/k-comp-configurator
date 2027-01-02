// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Orthogonal (Manhattan) Wire Segment Dragging & Per-Wire Auto-Route Reset
import { GRID_SNAP } from '../../../core/constants';
import { state } from '../../../store/state';
import { showToast } from '../../dom-utils';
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
import { capturePointerSafe, clientToSvg, getCanvasSvg, releasePointerSafe } from '../shared';
import { setHoveredNet } from './net-highlight';

const WIRE_SEG_GRID = GRID_SNAP / 2; // 6 px fine wire grid (half of 12 px card grid)

export interface SegmentDragStartMeta {
  instanceId: string;
  compPinId: string;
  segIdx: number;
  axis: SegmentAxis;
  basePts: readonly Point2D[];
  wireEl: SVGPathElement;
  haloEl: SVGPathElement;
}

/** Presses a segment; the route changes with the first move the drag controller passes on. */
export function startSegmentDrag(press: PointerEvent, meta: SegmentDragStartMeta): DragHandlers {
  const { axis, segIdx, instanceId, compPinId } = meta;
  const basePts = meta.basePts.map((p) => ({ x: p.x, y: p.y }));
  const lines = [meta.wireEl, meta.haloEl];
  const pathBefore = meta.wireEl.getAttribute('d') ?? '';
  const drawPath = (d: string): void => lines.forEach((line) => line.setAttribute('d', d));
  let latestPts = basePts;
  let moved = false;

  const begin = (): void => {
    moved = true;
    appBus.emit('tooltip:hide');
    setHoveredNet(null);
    capturePointerSafe(press.pointerId);
    getCanvasSvg().classList.add(`wire-seg-dragging-${axis}`);
  };
  const end = (): void => {
    releasePointerSafe(press.pointerId);
    getCanvasSvg().classList.remove(`wire-seg-dragging-${axis}`);
  };

  return {
    move(ev) {
      if (!moved) begin();
      const cursor = clientToSvg(ev.clientX, ev.clientY);
      const along = axis === 'h' ? cursor.y : cursor.x;
      const onGrid = state.snapToGrid && !ev.altKey;
      latestPts = dragOrthoSegment(basePts, segIdx, axis, onGrid ? Math.round(along / WIRE_SEG_GRID) * WIRE_SEG_GRID : along);
      drawPath(roundedOrthoPath(latestPts, 7));
    },
    drop() {
      end();
      // The drag only moved the line on the canvas so far: the project gets the path here (#86, #54)
      const changed = setWirePath(instanceId, compPinId, extractInteriorWaypoints(latestPts));
      if (!changed) drawPath(pathBefore);
    },
    /** A second finger starts a pinch (#86), or the press ended in place: the route stays. */
    cancel() {
      if (!moved) return;
      end();
      drawPath(pathBefore);
    }
  };
}

export function resetWireWaypoints(instanceId: string, compPinId: string): boolean {
  if (!setWirePath(instanceId, compPinId, [])) return false;
  const def = getCompDef(state.active.find((i) => i.instanceId === instanceId)?.compId ?? '');
  showToast(t('toast.wireRouteReset', { comp: def ? getDisplayLabel(def) : '', pin: compPinId }));
  return true;
}
