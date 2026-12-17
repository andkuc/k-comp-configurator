// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Tool Overlays: Unpoured Zone Outlines, Group Marquee & Highlights, MARK Origin Crosshair & Ruler Callout
import type { IntUm } from '../../../types';
import {
  computeRulerMetrics,
  formatShieldCoordValue,
  formatShieldLength,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  isGroupSelectionEmpty
} from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';

export interface ShieldToolOverlayState {
  readonly lightTheme: boolean;
  readonly isPreview: boolean;
  readonly groupBoxUm?: { readonly x1Um: IntUm; readonly y1Um: IntUm; readonly x2Um: IntUm; readonly y2Um: IntUm } | null;
  readonly groupDragDeltaUm?: { readonly dxUm: IntUm; readonly dyUm: IntUm } | null;
  readonly activeRulerUm?: { readonly x1Um: IntUm; readonly y1Um: IntUm; readonly x2Um: IntUm; readonly y2Um: IntUm } | null;
}

export function drawShieldToolOverlays(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  ov: ShieldToolOverlayState
): void {
  if (!store.doc || ov.isPreview) return;

  // 1. Unpoured copper zone outlines (so ripup-ed zones stay visibly inspectable)
  for (const z of store.doc.zones) {
    if (z.poured !== false || z.polygon.length < 3) continue;
    if (!store.layerVisibility[z.layer]) continue;
    ctx.save();
    ctx.beginPath();
    const p0 = store.worldToScreenPx(z.polygon[0].xUm, z.polygon[0].yUm);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < z.polygon.length; i++) {
      const pt = store.worldToScreenPx(z.polygon[i].xUm, z.polygon[i].yUm);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.strokeStyle = z.layer === 'F.Cu' ? '#f87171' : '#60a5fa';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Group selection highlights (parts, traces, vias + live drag ghost delta)
  if (!isGroupSelectionEmpty(store.groupSelection)) {
    const dx = ov.groupDragDeltaUm?.dxUm ?? 0;
    const dy = ov.groupDragDeltaUm?.dyUm ?? 0;
    const hiColor = ov.lightTheme ? '#0284c7' : '#38bdf8';
    const partSet = new Set(store.groupSelection.partIds);
    const traceSet = new Set(store.groupSelection.traceIds);
    const viaSet = new Set(store.groupSelection.viaIds);

    ctx.save();
    ctx.strokeStyle = hiColor;
    ctx.fillStyle = ov.lightTheme ? 'rgba(2, 132, 199, 0.12)' : 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1.8;

    for (const part of store.doc.parts) {
      if (!partSet.has(part.id)) continue;
      const cb = getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId));
      const tl = store.worldToScreenPx(cb.minX + dx, cb.minY + dy);
      const br = store.worldToScreenPx(cb.maxX + dx, cb.maxY + dy);
      ctx.fillRect(tl.x - 2, tl.y - 2, br.x - tl.x + 4, br.y - tl.y + 4);
      ctx.strokeRect(tl.x - 2, tl.y - 2, br.x - tl.x + 4, br.y - tl.y + 4);
    }

    ctx.lineCap = 'round';
    ctx.lineWidth = 4;
    for (const tr of store.doc.traces) {
      if (!traceSet.has(tr.id)) continue;
      const a = store.worldToScreenPx(tr.x1Um + dx, tr.y1Um + dy);
      const b = store.worldToScreenPx(tr.x2Um + dx, tr.y2Um + dy);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.lineWidth = 2;
    for (const v of store.doc.vias) {
      if (!viaSet.has(v.id)) continue;
      const sp = store.worldToScreenPx(v.xUm + dx, v.yUm + dy);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Active Group marquee rectangle
  if (ov.groupBoxUm) {
    const a = store.worldToScreenPx(ov.groupBoxUm.x1Um, ov.groupBoxUm.y1Um);
    const b = store.worldToScreenPx(ov.groupBoxUm.x2Um, ov.groupBoxUm.y2Um);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    ctx.save();
    ctx.fillStyle = ov.lightTheme ? 'rgba(2, 132, 199, 0.12)' : 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = ov.lightTheme ? '#0284c7' : '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 3]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // 4. MARK relative origin crosshair
  if (store.markOriginUm) {
    const sp = store.worldToScreenPx(store.markOriginUm.xUm, store.markOriginUm.yUm);
    const col = ov.lightTheme ? '#d97706' : '#fbbf24';
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sp.x - 10, sp.y);
    ctx.lineTo(sp.x + 10, sp.y);
    ctx.moveTo(sp.x, sp.y - 10);
    ctx.lineTo(sp.x, sp.y + 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '700 9px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('MARK', sp.x + 6, sp.y - 4);
    ctx.restore();
  }

  // 5. Ruler measurement line (live drag or last measurement while ruler tool is active)
  const ruler = ov.activeRulerUm || (store.toolMode === 'ruler' ? store.lastRuler : null);
  if (ruler) {
    const a = store.worldToScreenPx(ruler.x1Um, ruler.y1Um);
    const b = store.worldToScreenPx(ruler.x2Um, ruler.y2Um);
    const m = computeRulerMetrics(ruler.x1Um, ruler.y1Um, ruler.x2Um, ruler.y2Um);
    const unit = store.gridConfig.unit;
    const col = ov.lightTheme ? '#0369a1' : '#38bdf8';

    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const pt of [a, b]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    }

    const label = `${formatShieldLength(m.distUm, unit)}  (ΔX ${formatShieldCoordValue(m.dxUm, unit)}, ΔY ${formatShieldCoordValue(m.dyUm, unit)} ${unit}, ${m.angleDeg}°)`;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 - 12;
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = ov.lightTheme ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.fillRect(mx - tw / 2 - 6, my - 9, tw + 12, 18);
    ctx.strokeRect(mx - tw / 2 - 6, my - 9, tw + 12, 18);
    ctx.fillStyle = ov.lightTheme ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, mx, my);
    ctx.restore();
  }
}
