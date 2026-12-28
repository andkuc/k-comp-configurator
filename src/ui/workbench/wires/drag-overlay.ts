// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Drag-to-Rewire Drop-Target Overlay & Live Preview Wire (Inkscape-Safe, zero <filter>)
import { $ } from '../../dom-utils';
import { boardToMaster } from '../../../core/routing';
import { getActiveBoard } from '../../../boards';
import { t } from '../../../i18n/index';
import { isLightTheme } from '../../../store/ui-session';
import { createSvgEl } from '../shared';
import { getViewBox } from '../view-box';
import type { WireDragPicture } from './types';

/** `null`: takes the picture away. */
export function renderDragOverlay(dw: WireDragPicture | null): void {
  const layer = $('#dragOverlayLayer') as SVGGElement | null;
  if (!layer) return;
  layer.innerHTML = '';
  if (!dw) return;

  const validIds = new Set(dw.validTargets.map((tgt) => tgt.boardPinId));
  const lockedIds = new Set(dw.lockedTargets.map((lt) => lt.boardPinId));
  const light = isLightTheme();

  // Dim all non-valid board pins so valid green drop targets stand out immediately
  for (const [bpId, raw] of Object.entries(getActiveBoard().pins || {})) {
    if (validIds.has(bpId) || lockedIds.has(bpId)) continue;
    const pt = boardToMaster(raw.x, raw.y);
    layer.appendChild(createSvgEl('circle', {
      cx: pt.x.toFixed(1),
      cy: pt.y.toFixed(1),
      r: '5.5',
      fill: light ? 'rgba(248, 250, 252, 0.72)' : 'rgba(11, 17, 32, 0.72)'
    }));
  }

  // Draw amber dashed indicators on pins locked by enabled onboard peripherals
  for (const lt of dw.lockedTargets) {
    const isHov = Boolean(dw.hoveredLocked && dw.hoveredLocked.boardPinId === lt.boardPinId);
    layer.appendChild(createSvgEl('circle', {
      cx: lt.masterPt.x.toFixed(1),
      cy: lt.masterPt.y.toFixed(1),
      r: isHov ? '9.5' : '7.2',
      fill: isHov ? 'rgba(245, 158, 11, 0.30)' : 'rgba(245, 158, 11, 0.16)',
      stroke: '#f59e0b',
      'stroke-width': isHov ? '2.1' : '1.5',
      'stroke-dasharray': '3,2'
    }));

    if (isHov && lt.shortLabel) {
      layer.appendChild(createSvgEl('text', {
        x: lt.masterPt.x.toFixed(1),
        y: (lt.masterPt.y - 12).toFixed(1),
        fill: '#fbbf24',
        'font-family': 'Consolas, monospace',
        'font-size': '9.5',
        'font-weight': '800',
        'text-anchor': 'middle',
        stroke: '#090d16',
        'stroke-width': '3',
        'paint-order': 'stroke'
      }, `🔒 ${lt.shortLabel}`));
    }
  }

  // Draw bright emerald drop rings on all electrically valid free pins / I²C headers
  for (const tgt of dw.validTargets) {
    const isSnap = dw.snappedTarget === tgt;
    if (tgt.isCarrierHole) {
      const sz = isSnap ? 13 : 8.5;
      layer.appendChild(createSvgEl('rect', {
        x: (tgt.masterPt.x - sz / 2).toFixed(1),
        y: (tgt.masterPt.y - sz / 2).toFixed(1),
        width: String(sz),
        height: String(sz),
        rx: isSnap ? '3.2' : '2',
        class: isSnap ? 'pin-drop-snap' : 'pin-drop-target'
      }));
    } else if (tgt.isBreadboardTarget) {
      const bw = isSnap ? 28 : 22;
      const bh = isSnap ? 28 : 22;
      layer.appendChild(createSvgEl('rect', {
        x: (tgt.masterPt.x - bw / 2).toFixed(1),
        y: (tgt.masterPt.y - bh / 2).toFixed(1),
        width: String(bw),
        height: String(bh),
        rx: '6',
        class: isSnap ? 'pin-drop-snap' : 'pin-drop-target'
      }));
    } else {
      layer.appendChild(createSvgEl('circle', {
        cx: tgt.masterPt.x.toFixed(1),
        cy: tgt.masterPt.y.toFixed(1),
        r: isSnap ? '10.5' : '7.5',
        class: isSnap ? 'pin-drop-snap' : 'pin-drop-target'
      }));
    }

    const displayTag = isSnap && tgt.snapLabel ? tgt.snapLabel : tgt.shortLabel;
    if (displayTag) {
      layer.appendChild(createSvgEl('text', {
        x: tgt.masterPt.x.toFixed(1),
        y: (tgt.masterPt.y - (isSnap ? 13.5 : 10.5)).toFixed(1),
        fill: isSnap ? '#4ade80' : '#86efac',
        'font-family': 'Consolas, monospace',
        'font-size': isSnap ? '10.5' : '8.4',
        'font-weight': '800',
        'text-anchor': 'middle',
        stroke: '#090d16',
        'stroke-width': '3',
        'paint-order': 'stroke'
      }, displayTag));
    }
  }

  const end = dw.snappedTarget ? dw.snappedTarget.masterPt : dw.cursorPt;
  const midY = (dw.startPt.y + end.y) / 2;
  const d = dw.vertical
    ? `M ${dw.startPt.x.toFixed(1)} ${dw.startPt.y.toFixed(1)} C ${dw.startPt.x.toFixed(1)} ${midY.toFixed(1)}, ${end.x.toFixed(1)} ${midY.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`
    : `M ${dw.startPt.x.toFixed(1)} ${dw.startPt.y.toFixed(1)} C ${dw.exitX.toFixed(1)} ${dw.startPt.y.toFixed(1)}, ${dw.exitX.toFixed(1)} ${end.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;

  layer.appendChild(createSvgEl('path', {
    d,
    fill: 'none',
    stroke: dw.snappedTarget ? '#34d399' : '#38bdf8',
    'stroke-width': '7',
    'stroke-linecap': 'round',
    opacity: '0.32'
  }));

  layer.appendChild(createSvgEl('path', {
    d,
    fill: 'none',
    stroke: dw.color,
    'stroke-width': '3.2',
    'stroke-linecap': 'round',
    'stroke-dasharray': dw.snappedTarget ? '' : '7,4'
  }));

  const pillText = dw.snappedTarget
    ? t('drag.dropTo', { label: dw.snappedTarget.label })
    : (dw.hoveredLocked ? t('drag.lockedHint', { label: dw.hoveredLocked.label }) : t('drag.prompt'));
  const pw = pillText.length * 6.2 + 16;
  const vb = getViewBox();
  const vbLeft = vb.x + 8;
  const vbRight = vb.x + vb.w - pw - 8;
  const px = Math.max(vbLeft, Math.min(vbRight, end.x - pw / 2));
  const preferAbove = end.y - 44 >= vb.y + 6;
  const py = preferAbove ? (end.y - 44) : (end.y + 24);

  layer.appendChild(createSvgEl('rect', {
    x: px.toFixed(1),
    y: py.toFixed(1),
    width: pw.toFixed(1),
    height: '20',
    rx: '5',
    fill: dw.snappedTarget ? '#052e16' : '#0f172a',
    stroke: dw.snappedTarget ? '#34d399' : '#38bdf8',
    'stroke-width': '1.3'
  }));

  layer.appendChild(createSvgEl('text', {
    x: (px + 8).toFixed(1),
    y: (py + 13.5).toFixed(1),
    fill: dw.snappedTarget ? '#a7f3d0' : '#e2e8f0',
    'font-family': 'Consolas, monospace',
    'font-size': '10',
    'font-weight': '700'
  }, pillText));
}
