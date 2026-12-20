// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive SVG Canvas Layer (#circuitLayer & #circuitWiresLayer) with Module-Grade Pin Hover, Tooltips, Drag-to-Wire & Net Highlight
import { GRID_SNAP, SVG_NS } from '../../core/constants';
import { getDiscretePartDef } from '../../core/circuit';
import { getRotatedBoxBounds, type Point2D } from '../../core/routing';
import { escapeHtml, isLightTheme, state } from '../../core/state';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { $ } from '../dom-utils';
import { clientToSvg } from '../workbench/shared';
import { setHoveredNet } from '../workbench/wires/net-highlight';
import {
  CIRCUIT_PART_H,
  CIRCUIT_PART_W,
  getWorldCircuitPartPins,
  renderFramelessCircuitPartSvg
} from './part-svg';
import { startCircuitWireDrag } from './wire-drag';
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
  readonly onConnectBoardPin: (partId: string, pinId: string, boardPinId: string) => void;
  readonly onConnectPartPin: (partAId: string, pinAId: string, partBId: string, pinBId: string) => void;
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
  const netLabels = new Map<string, string>(doc.nets.map((n) => [n.id, n.label]));

  const partPosById = new Map<string, Point2D>();
  doc.parts.forEach((p, idx) => partPosById.set(p.id, getCircuitPartWorkbenchPos(p, idx)));
  const getPartPos = (partId: string, idx: number): Point2D =>
    partPosById.get(partId) || getCircuitPartWorkbenchPos(doc.parts[idx], idx);

  const wireCallbacks = {
    getSelectedWire: cb.getSelectedWire,
    getPartPos,
    onSelectWire: cb.onSelectWire,
    onDeleteWire: cb.onDeleteWire,
    onCommitWaypoints: cb.onCommitWaypoints,
    onConnectBoardPin: cb.onConnectBoardPin,
    onConnectPartPin: cb.onConnectPartPin
  };

  const buildNetPinPoints = (draggingPartId?: string): Map<string, CircuitPinWorldRef[]> => {
    const map = new Map<string, CircuitPinWorldRef[]>();
    const draggedPart = draggingPartId ? doc.parts.find((p) => p.id === draggingPartId) : null;
    const touchedNets = draggedPart ? new Set(Object.values(draggedPart.pinNets).filter(Boolean)) : null;
    doc.parts.forEach((p, idx) => {
      const def = getDiscretePartDef(p.partDefId, doc.customParts);
      if (!def) return;
      const pos = getPartPos(p.id, idx);
      const touchesDraggedNet = Boolean(touchedNets && Object.values(p.pinNets).some((nid) => touchedNets.has(nid)));
      const effectivePart = draggingPartId && (p.id === draggingPartId || touchesDraggedNet)
        ? { ...p, wireWaypoints: undefined }
        : p;
      const worldPins = getWorldCircuitPartPins(def, pos, p.rotation || 0, p.params);
      const bounds = getRotatedBoxBounds({ x: pos.x, y: pos.y, w: CIRCUIT_PART_W, h: CIRCUIT_PART_H }, p.rotation || 0);
      for (const wp of worldPins) {
        const nid = p.pinNets[wp.pinId];
        if (!nid) continue;
        let list = map.get(nid);
        if (!list) {
          list = [];
          map.set(nid, list);
        }
        list.push({ part: effectivePart, pinId: wp.pinId, pinName: wp.pinName, x: wp.x, y: wp.y, exitDir: wp.exitDir, bounds });
      }
    });
    return map;
  };

  doc.parts.forEach((part, idx) => {
    const def = getDiscretePartDef(part.partDefId, doc.customParts);
    if (!def) return;
    const pos = getPartPos(part.id, idx);
    const worldPins = getWorldCircuitPartPins(def, pos, part.rotation || 0, part.params);
    const worldPinMap = new Map(worldPins.map((wp) => [wp.pinId, wp]));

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

    // Pin hover glow, live App-Tooltip, net highlighting & natural Drag-to-Wire / Click-to-Wire!
    g.querySelectorAll<SVGGElement>('[data-circuit-pin]').forEach((pinEl) => {
      const pid = pinEl.getAttribute('data-pin-id') || '';
      const pinName = pinEl.getAttribute('data-pin-name') || pid;
      const wp = worldPinMap.get(pid);
      const netId = part.pinNets[pid] || '';

      pinEl.addEventListener('mouseenter', (ev) => {
        if (state.dragWire || state.dragComp || state.rotateComp) return;
        if (netId) setHoveredNet(netId);
        const netTxt = netId
          ? `<span class="badge">${escapeHtml(netLabels.get(netId) || netId.replace(/^NET_/, ''))}</span>`
          : `<span class="tip-muted">${escapeHtml(t('circuit.unconnected'))}</span>`;
        appBus.emit('tooltip:showCustom', {
          html: `<strong>${escapeHtml(part.refDes)} · ${escapeHtml(pinName)}</strong> ${netTxt}<br><span class="tip-accent">${escapeHtml(t('circuit.tipPinConnect'))}</span>`,
          ev
        });
      });
      pinEl.addEventListener('mousemove', (ev) => {
        if (!state.dragWire && !state.dragComp && !state.rotateComp) {
          appBus.emit('tooltip:move', { ev });
        }
      });
      pinEl.addEventListener('mouseleave', () => {
        if (netId) setHoveredNet(null);
        appBus.emit('tooltip:hide');
      });

      pinEl.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !wp) return;
        ev.stopPropagation();
        ev.preventDefault();
        appBus.emit('tooltip:hide');

        const startX = ev.clientX;
        const startY = ev.clientY;
        let startedDrag = false;

        const onMove = (me: PointerEvent): void => {
          if (startedDrag) return;
          if (Math.hypot(me.clientX - startX, me.clientY - startY) > 4.5) {
            startedDrag = true;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            startCircuitWireDrag(
              me,
              doc,
              {
                partId: part.id,
                pinId: pid,
                startPt: { x: wp.x, y: wp.y },
                exitDir: wp.exitDir,
                color: '#38bdf8'
              },
              {
                getPartPos,
                onConnectBoardPin: cb.onConnectBoardPin,
                onConnectPartPin: cb.onConnectPartPin
              }
            );
          }
        };
        const onUp = (): void => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });

      pinEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (pid) cb.onClickPartPin(part.id, pid);
      });
    });

    // Component body tooltip (suppressed when hovering a pin)
    g.addEventListener('mouseenter', (ev) => {
      if (state.dragWire || state.dragComp || state.rotateComp) return;
      if ((ev.target as Element | null)?.closest('[data-circuit-pin]')) return;
      appBus.emit('tooltip:showCustom', {
        html: `<strong>${escapeHtml(part.refDes)} · ${escapeHtml(def.name)}</strong> ${part.valueLabel ? `<span class="badge">${escapeHtml(part.valueLabel)}</span>` : ''}<br><span class="tip-muted">${escapeHtml(t('circuit.tipCardHint'))}</span>`,
        ev
      });
    });
    g.addEventListener('mousemove', (ev) => {
      if ((ev.target as Element | null)?.closest('[data-circuit-pin]')) return;
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev });
    });
    g.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));

    // Right-click on component -> rotate +90° immediately
    g.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      appBus.emit('tooltip:hide');
      cb.onRotatePart(part.id);
    });

    // Component drag to reposition (using accurate aspect-aware clientToSvg)
    g.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if ((ev.target as Element | null)?.closest('[data-circuit-pin]')) return;
      ev.stopPropagation();
      appBus.emit('tooltip:hide');
      setHoveredNet(null);

      if (!masterSvg) {
        cb.onSelectPart(part.id);
        return;
      }

      const startSvg = clientToSvg(ev.clientX, ev.clientY);
      let moved = false;
      let nextX = pos.x;
      let nextY = pos.y;

      const onMove = (me: PointerEvent): void => {
        const cur = clientToSvg(me.clientX, me.clientY);
        const dx = cur.x - startSvg.x;
        const dy = cur.y - startSvg.y;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        let rx = Math.round(pos.x + dx);
        let ry = Math.round(pos.y + dy);
        if (state.snapToGrid && !me.altKey) {
          rx = Math.round(rx / GRID_SNAP) * GRID_SNAP;
          ry = Math.round(ry / GRID_SNAP) * GRID_SNAP;
        }
        nextX = rx;
        nextY = ry;
        partPosById.set(part.id, { x: nextX, y: nextY });
        g.setAttribute('transform', `translate(${nextX}, ${nextY})`);
        // Live-rerender all connected wires smoothly while dragging (matching external module UX!)
        renderCircuitWiresLayer(wireLayer, doc, buildNetPinPoints(part.id), wireCallbacks);
      };

      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (moved) cb.onMovePart(part.id, nextX, nextY);
        else cb.onSelectPart(part.id);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    cardLayer.appendChild(g);
  });

  renderCircuitWiresLayer(wireLayer, doc, buildNetPinPoints(), wireCallbacks);
}
