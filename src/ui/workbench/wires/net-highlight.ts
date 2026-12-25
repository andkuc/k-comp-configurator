// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Electrical Net Highlighting & Hover-Only Board Pin Flags (Inkscape-Safe, zero <filter>)
import { getNetMeta } from '../../../core/net-meta';
import { state, isLightTheme } from '../../../core/state';
import { $ } from '../../dom-utils';
import { getCompDef, computeUartAssignments } from '../../../core/hardware';
import { getCarrierRowAnchorBoardPt } from '../../../core/carrier-breadboard';
import { boardToMaster, type Point2D } from '../../../core/routing';
import { getActiveBoard } from '../../../boards';
import { createSvgEl } from '../shared';

interface PinFlagEntry {
  pt: Point2D;
  dir: -1 | 1;
  label: string;
  color: string;
}

interface PlacedFlagBox {
  x: number;
  y: number;
  w: number;
}

export function setHoveredNet(netId: string | null): void {
  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (!svg) return;
  if (state.hoveredNet === netId) return;
  state.hoveredNet = netId || null;

  svg.querySelectorAll('.net-active').forEach((el) => el.classList.remove('net-active'));
  if (!state.hoveredNet) {
    svg.classList.remove('net-hovering');
    renderPinFlags();
    return;
  }
  svg.classList.add('net-hovering');
  svg.querySelectorAll(`[data-net-id="${state.hoveredNet}"]`).forEach((el) => {
    el.classList.add('net-active');
  });
  renderPinFlags();
}

export function renderPinFlags(): void {
  const layer = $('#pinFlagsLayer') as SVGGElement | null;
  if (!layer) return;
  layer.innerHTML = '';
  // Strictly hover-only (never permanently stuck on focus, and completely hidden during any drag/rotate/pan!)
  if (!state.hoveredNet || state.dragWire || state.dragWireSeg || state.dragComp || state.rotateComp || state.panning) return;

  const light = isLightTheme();
  const seen = new Map<string, PinFlagEntry>();
  const uartAssigns = computeUartAssignments();
  const board = getActiveBoard();

  for (const inst of state.active) {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot) continue;
    for (const p of def.pins) {
      const bpId = inst.pinMap[p.id];
      if (!bpId) continue;
      const net = getNetMeta(bpId);
      if (net.id !== state.hoveredNet) continue;
      if (seen.has(bpId)) continue;
      const raw = board.pins[bpId];
      if (!raw) continue;
      const anchor = getCarrierRowAnchorBoardPt(bpId) || raw;
      const mPt = boardToMaster(anchor.x, anchor.y);
      const isUartSig = p.role === 'UART_RX' || p.role === 'UART_TX';
      const uInfo = isUartSig ? uartAssigns[inst.instanceId] : null;
      const baseLbl = (raw.label || bpId).replace(/^PWR_/, '').replace(/^TOP_/, '').replace(/^EXT_/, '');
      const shortLbl = uInfo ? `${uInfo.shortTag} · ${baseLbl}` : baseLbl;
      // Push flags AWAY from the PCB pin row: above top headers, below mid/bottom headers
      const dir: -1 | 1 = raw.y < 145 ? -1 : 1;
      seen.set(bpId, { pt: mPt, dir, label: shortLbl, color: p.color || '#94a3b8' });
    }
  }

  // Also show board pin flags for discrete circuit board nets (e.g. R1 -> D8)
  if (state.circuit && state.circuit.boardId === board.id) {
    for (const net of state.circuit.nets) {
      if (net.id !== state.hoveredNet || net.scope !== 'board') continue;
      for (const bpId of net.boardPinIds) {
        if (seen.has(bpId)) continue;
        const raw = board.pins[bpId];
        if (!raw) continue;
        const anchor = getCarrierRowAnchorBoardPt(bpId) || raw;
        const mPt = boardToMaster(anchor.x, anchor.y);
        const shortLbl = (raw.label || bpId).replace(/^PWR_/, '').replace(/^TOP_/, '').replace(/^EXT_/, '');
        const dir: -1 | 1 = raw.y < 145 ? -1 : 1;
        const col = net.id === 'NET_5V' ? '#ef4444' : (net.id === 'NET_GND' ? '#94a3b8' : '#38bdf8');
        seen.set(bpId, { pt: mPt, dir, label: shortLbl, color: col });
      }
    }
  }

  const placedLabels: PlacedFlagBox[] = [];
  for (const { pt, dir, label, color } of seen.values()) {
    const w = Math.max(22, label.length * 5.6 + 9);
    const h = 14;
    const lx = pt.x;
    let ly = pt.y + dir * 22;
    // Stack strictly away from the pin header (never shift onto pt.y!)
    for (let tries = 0; tries < 5; tries++) {
      const collides = placedLabels.some((o) => Math.abs(o.x - lx) < (o.w + w) / 2 + 3 && Math.abs(o.y - ly) < h + 2);
      if (!collides) break;
      ly += dir * 16;
    }
    placedLabels.push({ x: lx, y: ly, w });

    // Thin leader line from pin dot to the flag edge
    layer.appendChild(createSvgEl('line', {
      x1: pt.x.toFixed(1),
      y1: (pt.y + dir * 5).toFixed(1),
      x2: lx.toFixed(1),
      y2: (ly - dir * (h / 2)).toFixed(1),
      stroke: color,
      'stroke-width': '1',
      'stroke-opacity': '0.75'
    }));

    layer.appendChild(createSvgEl('rect', {
      x: (lx - w / 2).toFixed(1),
      y: (ly - h / 2).toFixed(1),
      width: w.toFixed(1),
      height: String(h),
      rx: '4',
      fill: light ? '#0f172a' : '#020617',
      'fill-opacity': '0.84',
      stroke: color,
      'stroke-width': '1.1'
    }));

    layer.appendChild(createSvgEl('text', {
      x: lx.toFixed(1),
      y: (ly + 3.2).toFixed(1),
      fill: '#f8fafc',
      'font-family': 'Consolas, monospace',
      'font-size': '8.4',
      'font-weight': '800',
      'text-anchor': 'middle'
    }, label));
  }
}
