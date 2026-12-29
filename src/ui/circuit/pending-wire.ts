// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Waiting Circuit Wire: one pin is chosen, the second one is still to come. Banner, drop rings and, with a mouse or pen,
// the preview cable to the pointer. A finger has no position between taps, so it gets the rings alone (#95).
import { getDiscretePartDef } from '../../core/circuit';
import { html } from '../../core/html';
import type { Point2D } from '../../core/routing';
import { t } from '../../i18n/index';
import type { CircuitDocument } from '../../types';
import { $ } from '../dom-utils';
import { setHtml } from '../markup';
import { getCircuitPartWorkbenchPos } from './canvas-layer';
import { getWorldCircuitPartPins } from './part-svg';
import {
  clearCircuitDragOverlay,
  collectCircuitWireDropTargets,
  findNearestCircuitDropTarget,
  renderCircuitDragOverlay
} from './wire-drag';

export interface PendingWire {
  readonly partId: string;
  readonly pinId: string;
  /** Chosen with a finger. */
  readonly touch: boolean;
}

export function renderPendingWire(doc: CircuitDocument, pending: PendingWire, cursorPt: Point2D | null): void {
  const pIdx = doc.parts.findIndex((p) => p.id === pending.partId);
  const part = pIdx >= 0 ? doc.parts[pIdx] : null;
  const def = part ? getDiscretePartDef(part.partDefId, doc.customParts) : null;
  if (!part || !def) return;
  const pos = getCircuitPartWorkbenchPos(part, pIdx);
  const wp = getWorldCircuitPartPins(def, pos, part.rotation || 0, part.params).find((x) => x.pinId === pending.pinId);
  if (!wp) return;
  const getPos = (id: string, idx: number) => getCircuitPartWorkbenchPos(doc.parts.find((x) => x.id === id) || doc.parts[idx], idx);
  const targets = collectCircuitWireDropTargets(doc, part.id, wp.pinId, getPos);
  $('#masterSvg')?.classList.add('wiring-drag');
  renderCircuitDragOverlay(
    { partId: part.id, pinId: wp.pinId, startPt: { x: wp.x, y: wp.y }, exitDir: wp.exitDir, color: '#38bdf8' },
    targets,
    cursorPt,
    cursorPt && findNearestCircuitDropTarget(targets, cursorPt)
  );
}

export function renderPendingWireBanner(doc: CircuitDocument | null, pending: PendingWire | null): void {
  const banner = $('#circuitWireBanner') as HTMLElement | null;
  if (!banner) return;
  if (!pending || !doc) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    clearCircuitDragOverlay();
    return;
  }
  const part = doc.parts.find((p) => p.id === pending.partId);
  const from = `${part?.refDes || 'Part'}:${pending.pinId}`;
  banner.classList.remove('hidden');
  setHtml(banner, html`<span>⚡ ${t(pending.touch ? 'touch.wireFromPin' : 'circuit.wireFromPin', { from })}</span>`);
  if (pending.touch) renderPendingWire(doc, pending, null);
}
