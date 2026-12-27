// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive SVG Canvas Layer (#circuitLayer & #circuitWiresLayer) with Module-Grade Pin Hover, Tooltips, Drag-to-Wire & Net Highlight
import { GRID_SNAP, SVG_NS } from '../../core/constants';
import { getDiscretePartDef } from '../../core/circuit';
import { getRotatedBoxBounds, type Point2D } from '../../core/routing';
import { escapeHtml } from '../../core/html';
import { isLightTheme, state } from '../../core/state';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import type { CircuitDocument, CircuitPartInstance } from '../../types';
import { $ } from '../dom-utils';
import type { DragHandlers } from '../input/drags';
import { setTouchTarget } from '../input/touch-model';
import { canvasDrags } from '../workbench/canvas-drag';
import { selectOnly } from '../workbench/canvas-selection';
import { bindCanvasInfo } from '../workbench/info-tip';
import { clientToSvg, createSvgEl } from '../workbench/shared';
import { listModulePins } from '../workbench/wires/module-links';
import { setHoveredNet } from '../workbench/wires/net-highlight';
import { partName } from './part-names';
import {
  CIRCUIT_PART_H,
  CIRCUIT_PART_W,
  getWorldCircuitPartPins,
  renderFramelessCircuitPartSvg,
  type WorldCircuitPinAnchor
} from './part-svg';
import { circuitWireDragHandlers, isSupplyPart } from './wire-drag';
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
  /** Sets the selection without rendering (touch: `selectOnly()` renders). */
  readonly setSelection: (partId: string | null, wire: SelectedCircuitWire | null) => void;
  readonly onShowProperties: () => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onRotatePart: (partId: string) => void;
  readonly onClickPartPin: (partId: string, pinId: string, touch?: boolean) => void;
  readonly onConnectBoardPin: (partId: string, pinId: string, boardPinId: string) => void;
  readonly onConnectPartPin: (partAId: string, pinAId: string, partBId: string, pinBId: string) => void;
  readonly onConnectModulePin: (partId: string, pinId: string, instanceId: string, modulePinId: string) => void;
  readonly onMovePart: (partId: string, x: number, y: number) => void;
  readonly onSelectWire: (wire: SelectedCircuitWire | null) => void;
  readonly onDeleteWire: (wire: SelectedCircuitWire) => void;
  readonly onCommitWaypoints: (partId: string, wireKey: string, waypoints: Point2D[] | null) => void;
  readonly onCommitModuleWaypoints: (instanceId: string, modulePinId: string, waypoints: Point2D[] | null) => void;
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

/** Returns how to draw only the wires again. */
export function renderCircuitWorkbenchLayer(
  doc: CircuitDocument | null,
  cb: CircuitCanvasCallbacks
): () => void {
  const cardLayer = $('#circuitLayer') as SVGGElement | null;
  const wireLayer = $('#circuitWiresLayer') as SVGGElement | null;
  const masterSvg = $('#masterSvg') as SVGSVGElement | null;
  if (!cardLayer || !wireLayer) return () => {};

  cardLayer.innerHTML = '';
  wireLayer.innerHTML = '';
  if (!doc || doc.parts.length === 0) return () => {};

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
    selectWireByTouch: (wire: SelectedCircuitWire): void => selectOnly(() => cb.setSelection(null, wire)),
    getPartPos,
    onSelectWire: cb.onSelectWire,
    onDeleteWire: cb.onDeleteWire,
    onCommitWaypoints: cb.onCommitWaypoints,
    onCommitModuleWaypoints: cb.onCommitModuleWaypoints,
    onConnectBoardPin: cb.onConnectBoardPin,
    onConnectPartPin: cb.onConnectPartPin,
    onConnectModulePin: cb.onConnectModulePin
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

    const selection = {
      isSelected: () => cb.getSelectedPartId() === part.id,
      select: () => selectOnly(() => cb.setSelection(part.id, null))
    };

    // Component drag to reposition (using accurate aspect-aware clientToSvg)
    const movePart = (ev: PointerEvent): DragHandlers => {
      const startSvg = clientToSvg(ev.clientX, ev.clientY);
      let next: Point2D = pos;
      const showAt = (pt: Point2D): void => {
        partPosById.set(part.id, pt);
        g.setAttribute('transform', `translate(${pt.x}, ${pt.y})`);
      };
      return {
        move(me) {
          const cur = clientToSvg(me.clientX, me.clientY);
          let rx = Math.round(pos.x + cur.x - startSvg.x);
          let ry = Math.round(pos.y + cur.y - startSvg.y);
          if (state.snapToGrid && !me.altKey) {
            rx = Math.round(rx / GRID_SNAP) * GRID_SNAP;
            ry = Math.round(ry / GRID_SNAP) * GRID_SNAP;
          }
          next = { x: rx, y: ry };
          showAt(next);
          // Live-rerender all connected wires smoothly while dragging (matching external module UX!)
          renderCircuitWiresLayer(wireLayer, doc, buildNetPinPoints(part.id), wireCallbacks);
        },
        drop: () => cb.onMovePart(part.id, next.x, next.y),
        release: () => cb.onSelectPart(part.id),
        cancel() {
          if (next === pos) return;
          showAt(pos);
          renderCircuitWiresLayer(wireLayer, doc, buildNetPinPoints(), wireCallbacks);
        }
      };
    };

    // Pin hover glow, live App-Tooltip, net highlighting & natural Drag-to-Wire / Click-to-Wire!
    g.querySelectorAll<SVGGElement>('[data-circuit-pin]').forEach((pinEl) => {
      const pid = pinEl.getAttribute('data-pin-id') || '';
      const pinName = pinEl.getAttribute('data-pin-name') || pid;
      const wp = worldPinMap.get(pid);
      const netId = part.pinNets[pid] || '';

      const pullWire = (press: PointerEvent, from: WorldCircuitPinAnchor): DragHandlers => circuitWireDragHandlers(
        press,
        doc,
        { partId: part.id, pinId: pid, startPt: { x: from.x, y: from.y }, exitDir: from.exitDir, color: '#38bdf8' },
        wireCallbacks,
        false
      );
      const wireByTap = (): void => { if (pid) cb.onClickPartPin(part.id, pid, true); };
      bindCanvasInfo(pinEl, (touch) => {
        const netTxt = netId
          ? `<span class="badge">${escapeHtml(netLabels.get(netId) || netId.replace(/^NET_/, ''))}</span>`
          : `<span class="tip-muted">${escapeHtml(t('circuit.unconnected'))}</span>`;
        const hint = t(touch ? 'touch.pinHint' : 'circuit.tipPinConnect');
        return {
          netId,
          html: `<strong>${escapeHtml(part.refDes)} · ${escapeHtml(pinName)}</strong> ${netTxt}<br><span class="tip-accent">${escapeHtml(hint)}</span>`
        };
      }, {
        key: `cpin:${part.id}:${pid}`,
        pin: true,
        ...selection,
        activate: wireByTap,
        link: wireByTap,
        drag: (press) => (wp ? pullWire(press, wp) : null)
      });

      pinEl.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !wp) return;
        ev.stopPropagation();
        ev.preventDefault();
        appBus.emit('tooltip:hide');

        canvasDrags.begin(ev, () => pullWire(ev, wp));
      });

      pinEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (pid) cb.onClickPartPin(part.id, pid);
      });
    });

    // Component body tooltip (a pin puts its own over it)
    bindCanvasInfo(g, (touch) => {
      const value = part.valueLabel ? `<span class="badge">${escapeHtml(part.valueLabel)}</span>` : '';
      const hint = t(touch ? 'touch.cardHint' : 'circuit.tipCardHint');
      return { html: `<strong>${escapeHtml(part.refDes)} · ${escapeHtml(partName(def))}</strong> ${value}<br><span class="tip-muted">${escapeHtml(hint)}</span>` };
    }, {
      key: `part:${part.id}`,
      solid: true,
      ...selection,
      actions: () => ({
        title: `${part.refDes} · ${partName(def)}`,
        actions: [
          { icon: '↻', label: t('action.rotate'), run: () => cb.onRotatePart(part.id) },
          { icon: '⚙', label: t('action.properties'), run: cb.onShowProperties },
          { icon: '✕', label: t('action.remove'), danger: true, run: () => cb.onRemovePart(part.id) }
        ]
      }),
      drag: movePart
    });

    // Right-click on component -> rotate +90° immediately
    g.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      appBus.emit('tooltip:hide');
      cb.onRotatePart(part.id);
    });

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

      canvasDrags.begin(ev, () => movePart(ev));
    });

    cardLayer.appendChild(g);
  });

  // While a wire of the supply waits for its second end, the pins of servos and motor drivers take it, too.
  const pendingPart = doc.parts.find((p) => p.id === pendingKey?.split('::')[0]);
  if (pendingKey && pendingPart && isSupplyPart(pendingPart)) {
    const fromPin = pendingKey.split('::')[1];
    for (const pin of listModulePins()) {
      const hit = createSvgEl('circle', { cx: pin.x, cy: pin.y, r: 12, fill: 'transparent', 'data-module-pin': `${pin.instanceId}::${pin.pinId}` });
      const link = (): void => cb.onConnectModulePin(pendingPart.id, fromPin, pin.instanceId, pin.pinId);
      setTouchTarget(hit, { key: `mpin:${pin.instanceId}:${pin.pinId}`, pin: true, link });
      hit.addEventListener('click', (ev) => { ev.stopPropagation(); link(); });
      cardLayer.appendChild(hit);
    }
  }

  const drawWires = (): void => renderCircuitWiresLayer(wireLayer, doc, buildNetPinPoints(), wireCallbacks);
  drawWires();
  return drawWires;
}
