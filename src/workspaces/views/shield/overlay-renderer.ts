// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Copper Pour, 2-Layer Trace/Via, MST-Ratsnest, Live Clearance Halo, IPC-2221 & DRC Overlay Renderer
import type { CopperLayerId, PointUm, ShieldTraceSegment } from '../../../types';
import { buildQrSilkscreenRectsUm } from '../../../core/shield';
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

export function getOverlayPalette(light: boolean): ShieldOverlayPalette {
  if (light) {
    return {
      copperTop: '#dc2626',
      copperBottom: '#2563eb',
      pourTopFill: 'rgba(220, 38, 38, 0.16)',
      pourTopStroke: 'rgba(185, 28, 28, 0.55)',
      pourBotFill: 'rgba(37, 99, 235, 0.18)',
      pourBotStroke: 'rgba(29, 78, 216, 0.55)',
      viaCopper: '#b45309',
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
    viaCopper: '#f59e0b',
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

  const layers: ReadonlyArray<CopperLayerId> = store.activeLayer === 'B.Cu' ? ['F.Cu', 'B.Cu'] : ['B.Cu', 'F.Cu'];
  for (const layer of layers) {
    const isTop = layer === 'F.Cu';
    const layerIslands = store.pours.islands.filter((isl) => isl.layer === layer);
    if (layerIslands.length === 0) continue;

    ctx.save();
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
  selected: boolean,
  selectionColor: string
): void {
  const a = store.worldToScreenPx(tr.x1Um, tr.y1Um);
  const b = store.worldToScreenPx(tr.x2Um, tr.y2Um);
  const lw = Math.max(1.6, tr.widthUm * widthScalePx);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (selected) {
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
  const layers: ReadonlyArray<CopperLayerId> = store.activeLayer === 'B.Cu' ? ['F.Cu', 'B.Cu'] : ['B.Cu', 'F.Cu'];

  for (const layer of layers) {
    for (const tr of store.doc.traces) {
      if (tr.layer !== layer) continue;
      let color = layer === 'F.Cu' ? pal.copperTop : pal.copperBottom;
      const metric = store.showIpcOverlay ? metrics?.get(tr.id) : undefined;
      if (metric) {
        color = metric.status === 'critical' ? pal.ipcCrit : (metric.status === 'warn' ? pal.ipcWarn : pal.ipcOk);
      }
      drawTraceSegment(ctx, store, tr, color, scale, store.selectedTraceId === tr.id, pal.selection);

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
    if (store.selectedViaId === v.id) {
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

  const activeNet = store.routeDraft?.netId || store.astarPreview?.netId || null;
  ctx.save();
  ctx.setLineDash([4, 4]);
  for (const aw of airwires) {
    const a = store.worldToScreenPx(aw.fromXUm, aw.fromYUm);
    const b = store.worldToScreenPx(aw.toXUm, aw.toYUm);
    const isHi = activeNet === aw.netId;
    ctx.strokeStyle = isHi ? pal.ratsnestActive : pal.ratsnest;
    ctx.lineWidth = isHi ? 1.8 : 1.1;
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

  // 1. Live interactive 45° route + Clearance Halo
  const draft = store.routeDraft;
  if (draft && draft.previewSegments.length > 0) {
    const clrOk = !draft.clearance || draft.clearance.ok;
    const reqClr = draft.clearance?.requiredClearanceUm ?? (store.doc?.rules.minClearanceUm || 200);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Clearance halo envelope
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

    // Crisp 45° copper core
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

    // Violation dots along live route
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

  // 2. Single-Net A* Assist Ghost Proposal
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
    if (iss.category === 'connectivity') continue; // Already visualized via MST ratsnest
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

export function drawSilkGraphicsAndMultimeter(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  lightTheme: boolean
): void {
  if (!store.doc) return;
  const scale = store.viewport.pxPerMm / 1000;

  // 1. Vector Silkscreen QR & Text Graphics
  for (const g of store.doc.graphics) {
    if (g.kind === 'qr-project' && g.text) {
      const qr = buildQrSilkscreenRectsUm(g.text, g.xUm, g.yUm, g.sizeUm ?? 9000);
      ctx.save();
      ctx.fillStyle = g.layer === 'F.SilkS' ? (lightTheme ? '#0f172a' : '#f1f5f9') : '#8b5cf6';
      for (const rc of qr.rects) {
        const sp = store.worldToScreenPx(rc.xUm, rc.yUm);
        ctx.fillRect(sp.x, sp.y, Math.max(0.8, rc.widthUm * scale), Math.max(0.8, rc.heightUm * scale));
      }
      ctx.restore();
    }
  }

  // 2. Virtual DC Multimeter Voltage Callouts on Discrete Part Pads
  if (!store.showMultimeter || !store.dcReport) return;
  const shownNets = new Set<string>();
  ctx.save();
  ctx.font = '700 9.5px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pad of store.cachedPads) {
    if (!pad.netId || pad.partRole === 'base-header' || pad.partRole === 'mounting-hole') continue;
    if (shownNets.has(pad.netId)) continue;
    const nr = store.dcReport.nets.get(pad.netId);
    if (!nr) continue;
    shownNets.add(pad.netId);
    const sp = store.worldToScreenPx(pad.xUm, pad.yUm);
    const label = `${nr.voltageV.toFixed(2)}V${nr.adcCount !== undefined ? ` (${nr.adcCount})` : ''}`;
    const tw = Math.max(38, label.length * 6 + 8);
    ctx.fillStyle = lightTheme ? 'rgba(15, 23, 42, 0.88)' : 'rgba(2, 132, 199, 0.92)';
    ctx.fillRect(sp.x - tw / 2, sp.y - 19, tw, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, sp.x, sp.y - 12);
  }
  ctx.restore();
}
