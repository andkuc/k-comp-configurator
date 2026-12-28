// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Copper Areas: names of their nets, outlines of those without copper, outline of the selected one (#204, #205)
import type { PointUm } from '../../../types';
import { getZonePolygonUm, placePourLabels, type ComputedCopperPourReport, type PourLabel } from '../../../core/shield';
import type { ShieldOverlayPalette } from './overlay-palette';
import type { ShieldSessionStore } from './session-store';
import { viewSideLayerAlpha } from './view-side';

/** Font sizes in px: smaller cannot be read, larger is only louder. */
const LABEL_MIN_PX = 8;
const LABEL_MAX_PX = 12;
const LINE_HEIGHT = 1.2;

/** Every edit makes a new report, and only a new report can move a label. */
const labelsOfReport = new WeakMap<ComputedCopperPourReport, ReadonlyArray<PourLabel>>();

function labelsOf(store: ShieldSessionStore): ReadonlyArray<PourLabel> {
  const { doc, board, pours } = store;
  if (!doc || !board || !pours) return [];
  let labels = labelsOfReport.get(pours);
  if (!labels) labelsOfReport.set(pours, (labels = placePourLabels(doc, board, pours)));
  return labels;
}

/** The net on every area. Before traces and parts, so it never covers one. */
export function drawPourLabels(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, pal: ShieldOverlayPalette): void {
  if (!store.showCopperPours || store.canvasStyle === 'preview') return;
  const dimInactive = store.dimInactiveLayers && (store.phase === 'route' || store.toolMode === 'route');
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const label of labelsOf(store)) {
    if (!store.layerVisibility[label.layer]) continue;
    const px = Math.min(LABEL_MAX_PX, ((label.heightUm / 1000) * store.viewport.pxPerMm) / LINE_HEIGHT);
    if (px < LABEL_MIN_PX) continue;
    const at = store.worldToScreenPx(label.xUm, label.yUm);
    ctx.globalAlpha = (dimInactive && label.layer !== store.activeLayer ? 0.6 : 1) * viewSideLayerAlpha(store, label.layer);
    ctx.font = `700 ${px.toFixed(1)}px ui-monospace, Consolas, monospace`;
    ctx.fillStyle = label.layer === 'F.Cu' ? pal.pourTopLabel : pal.pourBotLabel;
    ctx.fillText(label.text, at.x, at.y);
  }
  ctx.restore();
}

function strokeRing(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, ring: ReadonlyArray<PointUm>): void {
  if (ring.length < 3) return;
  ctx.beginPath();
  ring.forEach((p, i) => {
    const { x, y } = store.worldToScreenPx(p.xUm, p.yUm);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
}

/** Areas without copper would be nowhere to see, neither after ripup nor when the filter for dead copper has taken it all. */
export function drawZoneOutlines(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, pal: ShieldOverlayPalette): void {
  const { doc, pours } = store;
  if (!doc || store.canvasStyle === 'preview') return;
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 4]);
  for (const z of doc.zones) {
    const isEmpty = z.poured === false || (z.polygon && pours?.emptyZoneIds.includes(z.id));
    if (!isEmpty || !store.layerVisibility[z.layer]) continue;
    ctx.strokeStyle = z.layer === 'F.Cu' ? pal.emptyTopStroke : pal.emptyBotStroke;
    strokeRing(ctx, store, getZonePolygonUm(doc, z));
  }

  const zone = store.getSelectedZone();
  if (zone && store.showCopperPours && store.layerVisibility[zone.layer]) {
    ctx.strokeStyle = pal.selection;
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    // As drawn, and for the pour of the board its copper: the board has an outline of its own
    const copper = zone.polygon ? [] : (pours?.islands ?? []).filter((i) => i.zoneId === zone.id).map((i) => i.outer);
    for (const ring of copper.length > 0 ? copper : [getZonePolygonUm(doc, zone)]) strokeRing(ctx, store, ring);
  }
  ctx.restore();
}
