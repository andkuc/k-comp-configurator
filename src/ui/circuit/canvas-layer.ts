// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive SVG Canvas Layer (#circuitLayer & #circuitWiresLayer) for Frameless Rotatable Discrete Parts & Manhattan Wires
import { SVG_NS } from '../../core/constants';
import { getDiscretePartDef } from '../../core/circuit';
import type { Point2D } from '../../core/routing';
import { isLightTheme, state } from '../../core/state';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { $ } from '../dom-utils';
import {
  CIRCUIT_PART_H,
  CIRCUIT_PART_W,
  getWorldCircuitPartPins,
  renderFramelessCircuitPartSvg
} from './part-svg';
import {
  renderCircuitWiresLayer,
  type CircuitPinWorldRef,
  type SelectedCircuitWire
} from './wire-renderer';

export interface CircuitCanvasCallbacks {
  readonly getSelectedPartId: () => string | null;
  readonly getSelectedWire: () => SelectedCircuitWire | null;
  readonly getPendingPinKey: () => string | null;
  readonly onSelectPart: (partId: string) => void;
  readonly onRotatePart: (partId: string) => void;
  readonly onClickPartPin: (partId: string, pinId: string) => void;
  readonly onMovePart: (partId: string, x: number, y: number) => void;
  readonly onSelectWire: (wire: SelectedCircuitWire | null) => void;
  readonly onDeleteWire: (wire: SelectedCircuitWire) => void;
  readonly onCommitWaypoints: (partId: string, wireKey: string, waypoints: Point2D[] | null) => void;
}

export function getCircuitPartWorkbenchPos(
  part: CircuitPartInstance,
  idx: number
): { readonly x: number; readonly y: number } {
  if (part.workbenchPos) return part.workbenchPos;
  const col = idx % 2;
  const row = Math.floor(idx / 2);
  return {
    x: 960 + col * (CIRCUIT_PART_W + 34),
    y: 120 + row * (CIRCUIT_PART_H + 42)
  };
}

function svgPointFromEvent(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } {
  const rect = svg.getBoundingClientRect();
  const vb = state.vb;
  const rx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
  const ry = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
  return {
    x: vb.x + rx * vb.w,
    y: vb.y + ry * vb.h
  };
}

export function renderCircuitWorkbenchLayer(
  doc: CircuitDocument | null,
  cb: CircuitCanvasCallbacks
): void {
  const cardLayer = $('#circuitLayer') as SVGGElement | null;
  const wireLayer = $('#circuitWiresLayer') as SVGGElement | null;
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (!cardLayer || !wireLayer) return;

  cardLayer.innerHTML = '';
  wireLayer.innerHTML = '';
  if (!doc || doc.parts.length === 0) return;

  const light = isLightTheme();
  const selectedId = cb.getSelectedPartId();
  const pendingKey = cb.getPendingPinKey();

  // Collect exact rotated world pin positions + outward exit directions per net
  const netPinPoints = new Map<string, CircuitPinWorldRef[]>();

  doc.parts.forEach((part, idx) => {
    const def = getDiscretePartDef(part.partDefId, doc.customParts);
    if (!def) return;
    const pos = getCircuitPartWorkbenchPos(part, idx);
    const worldPins = getWorldCircuitPartPins(def, pos, part.rotation || 0, part.params);

    for (const wp of worldPins) {
      const nid = part.pinNets[wp.pinId];
      if (!nid) continue;
      let list = netPinPoints.get(nid);
      if (!list) {
        list = [];
        netPinPoints.set(nid, list);
      }
      list.push({ part, pinId: wp.pinId, x: wp.x, y: wp.y, exitDir: wp.exitDir });
    }

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'circuit-card-group');
    g.setAttribute('data-circuit-card', part.id);
    g.setAttribute('transform', `translate(${pos.x}, ${pos.y})`);
    g.style.cursor = 'grab';
    g.innerHTML = renderFramelessCircuitPartSvg(part, def, {
      selected: selectedId === part.id,
      lightTheme: light,
      pendingPinKey: pendingKey
    });

    // Pin clicks -> pin-to-pin wiring (stop card drag)
    g.querySelectorAll<SVGGElement>('[data-circuit-pin]').forEach((pinEl) => {
      pinEl.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      pinEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const pid = pinEl.getAttribute('data-pin-id');
        if (pid) cb.onClickPartPin(part.id, pid);
      });
    });

    // Right-click on component -> rotate +90° immediately!
    g.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      cb.onRotatePart(part.id);
    });

    // Left-click select + smooth grid-snapped drag
    g.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !masterSvg) return;
      ev.stopPropagation();
      const startPt = svgPointFromEvent(masterSvg, ev.clientX, ev.clientY);
      let moved = false;
      let curX = pos.x;
      let curY = pos.y;

      const onMove = (me: PointerEvent): void => {
        const pt = svgPointFromEvent(masterSvg, me.clientX, me.clientY);
        const dx = pt.x - startPt.x;
        const dy = pt.y - startPt.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
        if (!moved) return;
        const rawX = pos.x + dx;
        const rawY = pos.y + dy;
        curX = state.snapToGrid && !me.altKey ? Math.round(rawX / 12) * 12 : Math.round(rawX);
        curY = state.snapToGrid && !me.altKey ? Math.round(rawY / 12) * 12 : Math.round(rawY);
        g.setAttribute('transform', `translate(${curX}, ${curY})`);
      };

      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (moved) cb.onMovePart(part.id, curX, curY);
        else cb.onSelectPart(part.id);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    cardLayer.appendChild(g);
  });

  // Render Manhattan/Curved draggable, selectable & deletable wires
  renderCircuitWiresLayer(wireLayer, doc, netPinPoints, {
    getSelectedWire: cb.getSelectedWire,
    onSelectWire: cb.onSelectWire,
    onDeleteWire: cb.onDeleteWire,
    onCommitWaypoints: cb.onCommitWaypoints
  });
}
