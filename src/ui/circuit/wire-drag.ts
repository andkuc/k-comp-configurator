// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Drag-to-Wire & Click-to-Wire Live Rubberband Overlay for Discrete Components (Matches Module Wire UX)
import { boardOf } from '../../boards';
import { getDiscretePartDef } from '../../core/circuit';
import { isShieldConnector, isSourcePart } from '../../core/power';
import { boardToMaster, type Point2D, type RoutingEdge } from '../../core/routing';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { state } from '../../store/state';
import { isLightTheme } from '../../store/ui-session';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { $ } from '../dom-utils';
import type { DragHandlers } from '../input/drags';
import { capturePointerSafe, clientToSvg, createSvgEl, releasePointerSafe } from '../workbench/shared';
import { getViewBox } from '../workbench/view-box';
import { listModulePins, type ModuleLinkTarget } from '../workbench/wires/module-links';
import { setHoveredNet } from '../workbench/wires/net-highlight';
import { getWorldCircuitPartPins } from './part-svg';

export type CircuitDropTarget =
  | {
      readonly kind: 'board-pin';
      readonly boardPinId: string;
      readonly label: string;
      readonly shortLabel: string;
      readonly pt: Point2D;
    }
  | {
      readonly kind: 'part-pin';
      readonly partId: string;
      readonly pinId: string;
      readonly label: string;
      readonly shortLabel: string;
      readonly pt: Point2D;
    }
  | {
      /** Supply pin of a servo or a motor driver. */
      readonly kind: 'module-pin';
      readonly instanceId: string;
      readonly pinId: string;
      readonly label: string;
      readonly shortLabel: string;
      readonly pt: Point2D;
    };

export interface CircuitWireDragOrigin {
  readonly partId: string;
  readonly pinId: string;
  readonly startPt: Point2D;
  readonly exitDir: RoutingEdge;
  readonly color: string;
}

export interface CircuitWireDragCallbacks {
  readonly getPartPos: (partId: string, idx: number) => Point2D;
  readonly onConnectBoardPin: (partId: string, pinId: string, boardPinId: string) => void;
  readonly onConnectPartPin: (partAId: string, pinAId: string, partBId: string, pinBId: string) => void;
  readonly onConnectModulePin: (partId: string, pinId: string, instanceId: string, modulePinId: string) => void;
}

/** Lead parts and connectors, too: a source rarely ends right at the module. */
export const isSupplyPart = (p: CircuitPartInstance): boolean =>
  isSourcePart(p) || isShieldConnector(p.partDefId) || p.partDefId === 'switch' || p.partDefId === 'fuse' || p.partDefId === 'diode';

function stepOut(pt: Point2D, dir: RoutingEdge, dist: number): Point2D {
  if (dir === 'left') return { x: pt.x - dist, y: pt.y };
  if (dir === 'right') return { x: pt.x + dist, y: pt.y };
  if (dir === 'top') return { x: pt.x, y: pt.y - dist };
  return { x: pt.x, y: pt.y + dist };
}

export function collectCircuitWireDropTargets(
  doc: CircuitDocument,
  originPartId: string,
  originPinId: string,
  getPartPos: (partId: string, idx: number) => Point2D
): CircuitDropTarget[] {
  const targets: CircuitDropTarget[] = [];

  // 1. All unblocked board pins (Signal, Power 5V/3V3/GND, I2C)
  for (const [bpId, meta] of Object.entries(boardOf(state).pins)) {
    if (meta.blocked) continue;
    const pt = boardToMaster(state, meta.x, meta.y);
    const shortLbl = (meta.label || bpId).replace(/^PWR_/, '').replace(/^TOP_/, '').replace(/^EXT_/, '');
    targets.push({
      kind: 'board-pin',
      boardPinId: bpId,
      label: meta.label || bpId,
      shortLabel: shortLbl,
      pt
    });
  }

  // 2. All other discrete component pins (at their exact rotated world positions)
  doc.parts.forEach((part, idx) => {
    const def = getDiscretePartDef(part.partDefId, doc.customParts);
    if (!def) return;
    const pos = getPartPos(part.id, idx);
    const pins = getWorldCircuitPartPins(def, pos, part.rotation || 0, part.params);
    for (const wp of pins) {
      if (part.id === originPartId && wp.pinId === originPinId) continue;
      targets.push({
        kind: 'part-pin',
        partId: part.id,
        pinId: wp.pinId,
        label: `${part.refDes}:${wp.pinName}`,
        shortLabel: `${part.refDes}:${wp.pinId}`,
        pt: { x: wp.x, y: wp.y }
      });
    }
  });

  // 3. Supply pins of servos and motor drivers, for the parts a supply is made of
  if (doc.parts.some((p) => p.id === originPartId && isSupplyPart(p))) {
    for (const { instanceId, pinId, label, x, y } of listModulePins()) {
      targets.push({ kind: 'module-pin', instanceId, pinId, label, shortLabel: pinId, pt: { x, y } });
    }
  }

  return targets;
}

/** The other direction: pins of the circuit a supply pin of a module can be wired to. */
export function listModuleLinkTargets(doc: CircuitDocument, getPartPos: (partId: string, idx: number) => Point2D): ModuleLinkTarget[] {
  return doc.parts.flatMap((part, idx) => {
    const def = isSupplyPart(part) ? getDiscretePartDef(part.partDefId, doc.customParts) : null;
    if (!def) return [];
    return getWorldCircuitPartPins(def, getPartPos(part.id, idx), part.rotation || 0, part.params).map((wp) => ({
      partId: part.id, pinId: wp.pinId, label: `${part.refDes}:${wp.pinName}`, shortLabel: `${part.refDes}:${wp.pinId}`, pt: { x: wp.x, y: wp.y }
    }));
  });
}

export function findNearestCircuitDropTarget(
  targets: ReadonlyArray<CircuitDropTarget>,
  cursor: Point2D
): CircuitDropTarget | null {
  let best: CircuitDropTarget | null = null;
  let bestDist = Infinity;
  for (const tgt of targets) {
    const maxR = tgt.kind === 'board-pin' ? 18 : 16;
    const d = Math.hypot(tgt.pt.x - cursor.x, tgt.pt.y - cursor.y);
    if (d < maxR && d < bestDist) {
      bestDist = d;
      best = tgt;
    }
  }
  return best;
}

export function renderCircuitDragOverlay(
  origin: CircuitWireDragOrigin,
  targets: ReadonlyArray<CircuitDropTarget>,
  cursorPt: Point2D | null,
  snapped: CircuitDropTarget | null
): void {
  const layer = $('#dragOverlayLayer') as SVGGElement | null;
  if (!layer) return;
  layer.innerHTML = '';

  const light = isLightTheme();

  // Draw glowing emerald drop rings on all reachable board & component pins
  for (const tgt of targets) {
    const isSnap = snapped === tgt;
    const r = isSnap ? 10 : (tgt.kind === 'part-pin' ? 6.5 : 7);
    layer.appendChild(createSvgEl('circle', {
      cx: tgt.pt.x.toFixed(1),
      cy: tgt.pt.y.toFixed(1),
      r: String(r),
      class: isSnap ? 'pin-drop-snap' : 'pin-drop-target'
    }));

    if (isSnap && tgt.shortLabel) {
      layer.appendChild(createSvgEl('text', {
        x: tgt.pt.x.toFixed(1),
        y: (tgt.pt.y - 13).toFixed(1),
        fill: '#4ade80',
        'font-family': 'Consolas, monospace',
        'font-size': '10',
        'font-weight': '800',
        'text-anchor': 'middle',
        stroke: light ? '#ffffff' : '#090d16',
        'stroke-width': '3',
        'paint-order': 'stroke'
      }, tgt.shortLabel));
    }
  }

  if (!cursorPt) return;

  // Smooth live preview cable with glow halo from origin pin to cursor / snapped pin
  const end = snapped ? snapped.pt : cursorPt;
  const c1 = stepOut(origin.startPt, origin.exitDir, 32);
  const c2 = { x: (c1.x + end.x) / 2, y: end.y };
  const d = `M ${origin.startPt.x.toFixed(1)} ${origin.startPt.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;

  layer.appendChild(createSvgEl('path', {
    d,
    fill: 'none',
    stroke: snapped ? '#34d399' : '#38bdf8',
    'stroke-width': '7',
    'stroke-linecap': 'round',
    opacity: '0.34'
  }));
  layer.appendChild(createSvgEl('path', {
    d,
    fill: 'none',
    stroke: snapped ? '#22c55e' : origin.color,
    'stroke-width': '3',
    'stroke-linecap': 'round',
    ...(snapped ? {} : { 'stroke-dasharray': '7,4' })
  }));

  // Floating status pill next to cursor (identical style to module wire drag)
  const pillText = snapped
    ? t('drag.dropTo', { label: snapped.label })
    : t('circuit.dragPrompt');
  const pw = pillText.length * 6.0 + 16;
  const view = getViewBox();
  const vbLeft = view.x + 8;
  const vbRight = view.x + view.w - pw - 8;
  const px = Math.max(vbLeft, Math.min(vbRight, end.x - pw / 2));
  const preferAbove = end.y - 42 >= view.y + 6;
  const py = preferAbove ? (end.y - 42) : (end.y + 22);

  layer.appendChild(createSvgEl('rect', {
    x: px.toFixed(1),
    y: py.toFixed(1),
    width: pw.toFixed(1),
    height: '20',
    rx: '5',
    fill: snapped ? '#052e16' : '#0f172a',
    stroke: snapped ? '#34d399' : '#38bdf8',
    'stroke-width': '1.3'
  }));
  layer.appendChild(createSvgEl('text', {
    x: (px + 8).toFixed(1),
    y: (py + 13.5).toFixed(1),
    fill: snapped ? '#a7f3d0' : '#e2e8f0',
    'font-family': 'Consolas, monospace',
    'font-size': '10',
    'font-weight': '700'
  }, pillText));
}

export function clearCircuitDragOverlay(): void {
  const layer = $('#dragOverlayLayer') as SVGGElement | null;
  if (layer) layer.innerHTML = '';
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (masterSvg) masterSvg.classList.remove('wiring-drag');
}

/**
 * Drag-to-wire from a discrete component pin or a wire end-handle (`canvasDrags`). `immediate`: the end-handle follows the
 * mouse from the press on; pins, touch and pen start with the first move past the drag threshold.
 */
export function circuitWireDragHandlers(
  press: PointerEvent,
  doc: CircuitDocument,
  origin: CircuitWireDragOrigin,
  cb: CircuitWireDragCallbacks,
  immediate: boolean
): DragHandlers {
  let targets: CircuitDropTarget[] | null = null;
  let snapped: CircuitDropTarget | null = null;

  const follow = (ev: PointerEvent): void => {
    if (!targets) {
      appBus.emit('tooltip:hide');
      setHoveredNet(null);
      capturePointerSafe(press.pointerId);
      $('#masterSvg')?.classList.add('wiring-drag');
      targets = collectCircuitWireDropTargets(doc, origin.partId, origin.pinId, cb.getPartPos);
    }
    const cursorPt = clientToSvg(ev.clientX, ev.clientY);
    snapped = findNearestCircuitDropTarget(targets, cursorPt);
    renderCircuitDragOverlay(origin, targets, cursorPt, snapped);
  };
  const stop = (): void => {
    if (!targets) return;
    releasePointerSafe(press.pointerId);
    clearCircuitDragOverlay();
  };

  if (immediate) follow(press);
  return {
    immediate,
    move: follow,
    drop() {
      stop();
      if (snapped?.kind === 'board-pin') cb.onConnectBoardPin(origin.partId, origin.pinId, snapped.boardPinId);
      else if (snapped?.kind === 'module-pin') cb.onConnectModulePin(origin.partId, origin.pinId, snapped.instanceId, snapped.pinId);
      else if (snapped) cb.onConnectPartPin(origin.partId, origin.pinId, snapped.partId, snapped.pinId);
    },
    cancel: stop
  };
}
