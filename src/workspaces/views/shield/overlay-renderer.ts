// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Copper Pour, 2-Layer Trace/Via (with Layer Dimming & Hover Net Glow), Ratsnest, Silkscreen & DRC Renderer
import type { CopperLayerId, PlacedShieldPart, PointUm, ShieldTraceSegment } from '../../../types';
import { buildQrSilkscreenRectsUm, getMetricHardwareSpec } from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';

export interface ShieldOverlayPalette {
  copperTop: string;
  copperBottom: string;
  pourTopFill: string;
  pourTopStroke: string;
  pourBotFill: string;
  pourBotStroke: string;
  viaCopper: string;
  drillHole: string;
  ratsnest: string;
  ratsnestActive: string;
  haloOk: string;
  haloErr: string;
  astarGhost: string;
  selection: string;
  ipcOk: string;
  ipcWarn: string;
  ipcCrit: string;
  drcErr: string;
  drcWarn: string;
}

export function getOverlayPalette(light: boolean, preview = false): ShieldOverlayPalette {
  if (preview) {
    return {
      copperTop: '#1f8a57',
      copperBottom: '#135c3a',
      pourTopFill: 'rgba(31, 138, 87, 0.34)',
      pourTopStroke: 'rgba(52, 211, 153, 0.45)',
      pourBotFill: 'rgba(19, 92, 58, 0.38)',
      pourBotStroke: 'rgba(34, 197, 94, 0.30)',
      viaCopper: '#eab308',
      drillHole: light ? '#cbd5e1' : '#090e1a',
      ratsnest: 'transparent',
      ratsnestActive: '#38bdf8',
      haloOk: 'rgba(34, 197, 94, 0.24)',
      haloErr: 'rgba(239, 68, 68, 0.36)',
      astarGhost: '#34d399',
      selection: '#38bdf8',
      ipcOk: '#22c55e',
      ipcWarn: '#f59e0b',
      ipcCrit: '#ef4444',
      drcErr: '#ef4444',
      drcWarn: '#f59e0b'
    };
  }
  if (light) {
    return {
      copperTop: '#dc2626',
      copperBottom: '#2563eb',
      pourTopFill: 'rgba(220, 38, 38, 0.16)',
      pourTopStroke: 'rgba(185, 28, 28, 0.55)',
      pourBotFill: 'rgba(37, 99, 235, 0.18)',
      pourBotStroke: 'rgba(29, 78, 216, 0.55)',
      viaCopper: '#ca8a04',
      drillHole: '#f8fafc',
      ratsnest: 'rgba(180, 83, 9, 0.72)',
      ratsnestActive: '#0284c7',
      haloOk: 'rgba(22, 163, 74, 0.22)',
      haloErr: 'rgba(220, 38, 38, 0.30)',
      astarGhost: '#059669',
      selection: '#0284c7',
      ipcOk: '#16a34a',
      ipcWarn: '#d97706',
      ipcCrit: '#dc2626',
      drcErr: '#dc2626',
      drcWarn: '#d97706'
    };
  }
  return {
    copperTop: '#ef4444',
    copperBottom: '#3b82f6',
    pourTopFill: 'rgba(239, 68, 68, 0.20)',
    pourTopStroke: 'rgba(248, 113, 113, 0.55)',
    pourBotFill: 'rgba(59, 130, 246, 0.22)',
    pourBotStroke: 'rgba(96, 165, 250, 0.55)',
    viaCopper: '#eab308',
    drillHole: '#0b1120',
    ratsnest: 'rgba(250, 204, 21, 0.65)',
    ratsnestActive: '#38bdf8',
    haloOk: 'rgba(34, 197, 94, 0.24)',
    haloErr: 'rgba(239, 68, 68, 0.36)',
    astarGhost: '#34d399',
    selection: '#38bdf8',
    ipcOk: '#22c55e',
    ipcWarn: '#f59e0b',
    ipcCrit: '#ef4444',
    drcErr: '#ef4444',
    drcWarn: '#f59e0b'
  };
}

function appendLoopPath(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, pts: ReadonlyArray<PointUm>): void {
  if (pts.length < 3) return;
  const p0 = store.worldToScreenPx(pts[0].xUm, pts[0].yUm);
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < pts.length; i++) {
    const p = store.worldToScreenPx(pts[i].xUm, pts[i].yUm);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

export function drawCopperPours(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette
): void {
  if (!store.showCopperPours || !store.pours || store.pours.islands.length === 0) return;

  const dimInactive = store.canvasStyle === 'cad' && (store.phase === 'route' || store.toolMode === 'route');
  const layers: ReadonlyArray<CopperLayerId> = store.activeLayer === 'B.Cu' ? ['F.Cu', 'B.Cu'] : ['B.Cu', 'F.Cu'];
  for (const layer of layers) {
    const isTop = layer === 'F.Cu';
    const layerIslands = store.pours.islands.filter((isl) => isl.layer === layer);
    if (layerIslands.length === 0) continue;

    ctx.save();
    if (dimInactive && layer !== store.activeLayer) ctx.globalAlpha = 0.35;
    ctx.fillStyle = isTop ? pal.pourTopFill : pal.pourBotFill;
    ctx.strokeStyle = isTop ? pal.pourTopStroke : pal.pourBotStroke;
    ctx.lineWidth = 1;
    for (const isl of layerIslands) {
      ctx.beginPath();
      appendLoopPath(ctx, store, isl.outer);
      for (const hole of isl.holes) {
        appendLoopPath(ctx, store, hole);
      }
      ctx.fill('evenodd');
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawTraceSegment(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  tr: ShieldTraceSegment,
  color: string,
  widthScalePx: number,
  highlighted: boolean,
  selectionColor: string,
  alpha: number
): void {
  const a = store.worldToScreenPx(tr.x1Um, tr.y1Um);
  const b = store.worldToScreenPx(tr.x2Um, tr.y2Um);
  const lw = Math.max(1.8, tr.widthUm * widthScalePx);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (highlighted) {
    ctx.strokeStyle = selectionColor;
    ctx.lineWidth = lw + 4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

export function drawTracesAndVias(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette
): void {
  if (!store.doc) return;
  const scale = store.viewport.pxPerMm / 1000;
  const metrics = store.preflight?.ipc2221.traceMetrics;
  const isPreview = store.canvasStyle === 'preview';
  const dimInactive = !isPreview && (store.phase === 'route' || store.toolMode === 'route');
  const activeNet = store.routeDraft?.netId || store.hoveredNetId || null;
  const layers: ReadonlyArray<CopperLayerId> = store.activeLayer === 'B.Cu' ? ['F.Cu', 'B.Cu'] : ['B.Cu', 'F.Cu'];

  for (const layer of layers) {
    for (const tr of store.doc.traces) {
      if (tr.layer !== layer) continue;
      let color = layer === 'F.Cu' ? pal.copperTop : pal.copperBottom;
      const metric = !isPreview && store.showIpcOverlay ? metrics?.get(tr.id) : undefined;
      if (metric) {
        color = metric.status === 'critical' ? pal.ipcCrit : (metric.status === 'warn' ? pal.ipcWarn : pal.ipcOk);
      }
      const isHi = store.selectedTraceId === tr.id || Boolean(activeNet && tr.netId === activeNet);
      const alpha = isHi ? 1 : (dimInactive && layer !== store.activeLayer ? 0.35 : 1);
      drawTraceSegment(ctx, store, tr, color, scale, isHi, pal.selection, alpha);

      if (metric && metric.status !== 'ok' && store.viewport.pxPerMm >= 3.5) {
        const mid = store.worldToScreenPx(Math.round((tr.x1Um + tr.x2Um) / 2), Math.round((tr.y1Um + tr.y2Um) / 2));
        ctx.save();
        ctx.font = '700 9px ui-monospace, Consolas, monospace';
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`+${metric.estimatedDeltaTC.toFixed(0)}K`, mid.x, mid.y - 4);
        ctx.restore();
      }
    }
  }

  for (const v of store.doc.vias) {
    const sp = store.worldToScreenPx(v.xUm, v.yUm);
    const outerR = Math.max(2.6, (v.diameterUm / 2) * scale);
    const drillR = Math.max(1.2, (v.drillUm / 2) * scale);
    ctx.save();
    if (store.selectedViaId === v.id || (activeNet && v.netId === activeNet)) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, outerR + 3, 0, Math.PI * 2);
      ctx.strokeStyle = pal.selection;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, outerR, 0, Math.PI * 2);
    ctx.fillStyle = pal.viaCopper;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, drillR, 0, Math.PI * 2);
    ctx.fillStyle = pal.drillHole;
    ctx.fill();
    ctx.restore();
  }
}

export function drawRatsnest(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette
): void {
  if (!store.showRatsnest || !store.preflight) return;
  const airwires = store.preflight.connectivity.airwires;
  if (airwires.length === 0) return;

  const activeNet = store.routeDraft?.netId || store.astarPreview?.netId || store.hoveredNetId || null;
  ctx.save();
  ctx.setLineDash([4, 4]);
  for (const aw of airwires) {
    const a = store.worldToScreenPx(aw.fromXUm, aw.fromYUm);
    const b = store.worldToScreenPx(aw.toXUm, aw.toYUm);
    const isHi = activeNet === aw.netId;
    ctx.strokeStyle = isHi ? pal.ratsnestActive : pal.ratsnest;
    ctx.lineWidth = isHi ? 2.1 : 1.1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLiveRouteAndAStar(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette
): void {
  const scale = store.viewport.pxPerMm / 1000;

  const draft = store.routeDraft;
  if (draft && draft.previewSegments.length > 0) {
    const clrOk = !draft.clearance || draft.clearance.ok;
    const reqClr = draft.clearance?.requiredClearanceUm ?? (store.doc?.rules.minClearanceUm || 200);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = clrOk ? pal.haloOk : pal.haloErr;
    ctx.lineWidth = Math.max(6, (draft.widthUm + 2 * reqClr) * scale);
    ctx.beginPath();
    for (const seg of draft.previewSegments) {
      const a = store.worldToScreenPx(seg.x1Um, seg.y1Um);
      const b = store.worldToScreenPx(seg.x2Um, seg.y2Um);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    ctx.strokeStyle = draft.layer === 'F.Cu' ? pal.copperTop : pal.copperBottom;
    ctx.lineWidth = Math.max(2, draft.widthUm * scale);
    ctx.beginPath();
    for (const seg of draft.previewSegments) {
      const a = store.worldToScreenPx(seg.x1Um, seg.y1Um);
      const b = store.worldToScreenPx(seg.x2Um, seg.y2Um);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    if (draft.clearance && !draft.clearance.ok) {
      for (const hit of draft.clearance.violations.slice(0, 6)) {
        const sp = store.worldToScreenPx(hit.xUm, hit.yUm);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = pal.drcErr;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  const astar = store.astarPreview;
  if (astar && astar.traces.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 4]);
    for (const seg of astar.traces) {
      const a = store.worldToScreenPx(seg.x1Um, seg.y1Um);
      const b = store.worldToScreenPx(seg.x2Um, seg.y2Um);
      ctx.strokeStyle = pal.astarGhost;
      ctx.lineWidth = Math.max(2.4, seg.widthUm * scale);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const v of astar.vias) {
      const sp = store.worldToScreenPx(v.xUm, v.yUm);
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(4, (v.diameterUm / 2) * scale), 0, Math.PI * 2);
      ctx.strokeStyle = pal.astarGhost;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawDrcMarkers(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette
): void {
  if (!store.showDrcMarkers || !store.preflight) return;
  for (const iss of store.preflight.issues) {
    if (iss.xUm === undefined || iss.yUm === undefined) continue;
    if (iss.category === 'connectivity') continue;
    const sp = store.worldToScreenPx(iss.xUm, iss.yUm);
    const focused = store.focusedIssueId === iss.id;
    const r = focused ? 10 : 6;
    const col = iss.severity === 'error' ? pal.drcErr : pal.drcWarn;

    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = focused ? col : 'transparent';
    ctx.globalAlpha = focused ? 0.25 : 1;
    ctx.lineWidth = focused ? 2.6 : 1.6;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - r);
    ctx.lineTo(sp.x + r, sp.y);
    ctx.lineTo(sp.x, sp.y + r);
    ctx.lineTo(sp.x - r, sp.y);
    ctx.closePath();
    if (focused) ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    ctx.restore();
  }
}

export function drawSilkGraphics(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  lightTheme: boolean,
  isPreview = false
): void {
  if (!store.doc) return;
  const scale = store.viewport.pxPerMm / 1000;

  for (const g of store.doc.graphics) {
    const fgColor =
      isPreview
        ? '#f8fafc'
        : g.layer === 'F.SilkS'
          ? (lightTheme ? '#0f172a' : '#f1f5f9')
          : '#8b5cf6';

    if (g.kind === 'qr-project' && g.text) {
      const qr = buildQrSilkscreenRectsUm(g.text, g.xUm, g.yUm, g.sizeUm ?? 9000);
      ctx.save();
      ctx.fillStyle = fgColor;
      for (const rc of qr.rects) {
        const sp = store.worldToScreenPx(rc.xUm, rc.yUm);
        ctx.fillRect(sp.x, sp.y, Math.max(0.8, rc.widthUm * scale), Math.max(0.8, rc.heightUm * scale));
      }
      ctx.restore();
    } else if (g.kind === 'text' && g.text) {
      const sp = store.worldToScreenPx(g.xUm, g.yUm);
      const pxH = Math.max(10, (g.heightUm ?? 1500) * scale);
      ctx.save();
      ctx.font = `700 ${Math.min(22, pxH)}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = fgColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.text, sp.x, sp.y);
      ctx.restore();
    }
  }
}

/**
 * Renders a crisp, high-contrast 2D top-down representation of a Hex Standoff or Round Spacer
 * (visible in Dark Mode, Light Mode, CAD Mode & Board Preview, regardless of NPTH/PTH pad kind).
 */
export function drawStandoff2D(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  part: PlacedShieldPart,
  lightTheme: boolean,
  isPreview: boolean
): void {
  const sp = part.standoff;
  if (!sp) return;
  const spec = getMetricHardwareSpec(sp.thread);
  const center = store.worldToScreenPx(part.xUm, part.yUm);
  const pxPerMm = store.viewport.pxPerMm;
  const outerMm = sp.form === 'hex' ? spec.hexAcrossCornersMm : spec.roundOdMm;
  const rOuter = Math.max(4.5, (outerMm * 0.5) * pxPerMm);
  const rInnerFlat = Math.max(3.2, (spec.hexAcrossFlatsMm * 0.5) * pxPerMm);
  const rDrill = Math.max(2.0, (spec.drillMm * 0.5) * pxPerMm);

  // High-contrast material colors tailored for both Dark & Light Mode
  const fillMap = {
    brass: '#eab308',
    steel: '#cbd5e1',
    'nylon-black': lightTheme ? '#334155' : '#64748b',
    'nylon-white': '#f1f5f9'
  } as const;
  const strokeMap = {
    brass: lightTheme && !isPreview ? '#a16207' : '#fef08a',
    steel: lightTheme && !isPreview ? '#475569' : '#f8fafc',
    'nylon-black': lightTheme && !isPreview ? '#0f172a' : '#cbd5e1',
    'nylon-white': lightTheme && !isPreview ? '#475569' : '#ffffff'
  } as const;

  const fillCol = fillMap[sp.material] || '#eab308';
  const strokeCol = strokeMap[sp.material] || '#fef08a';

  ctx.save();
  ctx.beginPath();
  if (sp.form === 'hex') {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + (part.rotationDeg * Math.PI) / 180;
      const hx = center.x + Math.cos(a) * rOuter;
      const hy = center.y + Math.sin(a) * rOuter;
      if (i === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
  } else {
    ctx.arc(center.x, center.y, rOuter, 0, Math.PI * 2);
  }

  ctx.fillStyle = fillCol;
  ctx.globalAlpha = isPreview ? 0.92 : 0.58;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = Math.max(1.6, Math.min(2.6, pxPerMm * 0.28));
  if (part.side === 'bottom' && !isPreview) ctx.setLineDash([4, 2]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle chamfer circle on Hex Standoff (classic top-down mechanical CAD look)
  if (sp.form === 'hex' && rInnerFlat > rDrill + 1.5) {
    ctx.beginPath();
    ctx.arc(center.x, center.y, rInnerFlat * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = strokeCol;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Center drill hole bore
  ctx.beginPath();
  ctx.arc(center.x, center.y, rDrill, 0, Math.PI * 2);
  ctx.fillStyle = isPreview ? (lightTheme ? '#cbd5e1' : '#090e1a') : (lightTheme ? '#f8fafc' : '#0b1120');
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Male stud indicator inside bore when M/F (shield-side stud) or M/M
  const hasTopStud = sp.gender === 'mm' || (sp.gender === 'mf' && !sp.flipStud);
  if (hasTopStud) {
    ctx.beginPath();
    ctx.arc(center.x, center.y, Math.max(1.6, rDrill * 0.62), 0, Math.PI * 2);
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}
