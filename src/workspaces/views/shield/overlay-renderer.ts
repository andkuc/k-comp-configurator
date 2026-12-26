// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Copper Pour, 2-Layer Trace/Via (with Layer Dimming & Hover Net Glow), Ratsnest, Live Route / A* Preview & DRC Renderer
import type { CopperLayerId, PointUm, ShieldTraceSegment } from '../../../types';
import type { LiveClearanceHit } from '../../../core/shield';
import type { ShieldOverlayPalette } from './overlay-palette';
import type { ShieldSessionStore } from './session-store';
import { copperLayerDrawOrder, viewSideLayerAlpha } from './view-side';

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

  const isPreview = store.canvasStyle === 'preview';
  const dimInactive = !isPreview && store.dimInactiveLayers && (store.phase === 'route' || store.toolMode === 'route');
  const layers: ReadonlyArray<CopperLayerId> = copperLayerDrawOrder(store);
  for (const layer of layers) {
    if (!isPreview && !store.layerVisibility[layer]) continue;
    const isTop = layer === 'F.Cu';
    const layerIslands = store.pours.islands.filter((isl) => isl.layer === layer);
    if (layerIslands.length === 0) continue;

    ctx.save();
    ctx.globalAlpha = (dimInactive && layer !== store.activeLayer ? 0.35 : 1) * viewSideLayerAlpha(store, layer);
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
  const dimInactive = !isPreview && store.dimInactiveLayers && (store.phase === 'route' || store.toolMode === 'route');
  const activeNet = store.routeDraft?.netId || store.hoveredNetId || null;
  const layers: ReadonlyArray<CopperLayerId> = copperLayerDrawOrder(store);

  for (const layer of layers) {
    if (!isPreview && !store.layerVisibility[layer]) continue;
    for (const tr of store.doc.traces) {
      if (tr.layer !== layer) continue;
      let color = layer === 'F.Cu' ? pal.copperTop : pal.copperBottom;
      const metric = !isPreview && store.showIpcOverlay ? metrics?.get(tr.id) : undefined;
      if (metric) {
        color = metric.status === 'critical' ? pal.ipcCrit : (metric.status === 'warn' ? pal.ipcWarn : pal.ipcOk);
      }
      const isHi = store.selectedTraceId === tr.id || Boolean(activeNet && tr.netId === activeNet);
      const alpha = isHi ? 1 : (dimInactive && layer !== store.activeLayer ? 0.35 : 1) * viewSideLayerAlpha(store, layer);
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

/** Circles where a route has less room than the rules ask for. */
function drawTightPlaces(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  pal: ShieldOverlayPalette,
  hits: ReadonlyArray<LiveClearanceHit>
): void {
  ctx.strokeStyle = pal.drcErr;
  ctx.lineWidth = 2;
  for (const hit of hits.slice(0, 6)) {
    const sp = store.worldToScreenPx(hit.xUm, hit.yUm);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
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

    drawTightPlaces(ctx, store, pal, draft.clearance?.violations ?? []);
    ctx.restore();
  }

  const astar = store.astarPreview;
  if (astar && astar.traces.length > 0) {
    const color = astar.tight.length > 0 ? pal.drcErr : pal.astarGhost;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 4]);
    for (const seg of astar.traces) {
      const a = store.worldToScreenPx(seg.x1Um, seg.y1Um);
      const b = store.worldToScreenPx(seg.x2Um, seg.y2Um);
      ctx.strokeStyle = color;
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
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    drawTightPlaces(ctx, store, pal, astar.tight);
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
