// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared 5-Layer Vector Graphics 2D Renderer (Canvas 2D + Live Tool Rubber-Band Drafts + 3D Texture Helper)
import type { IntUm, PointUm, ShieldDocument, ShieldGraphicItem, ShieldLayerId } from '../../../types';
import {
  autoSilkscreenLabelToGraphic,
  build45PolylineUm,
  distPointsUm,
  flattenGraphicItem,
  formatShieldLength,
  getAutoSilkscreenLabels,
  getGraphicBoundsUm,
  solveArcFrom3PointsUm,
  tessellateArcUm,
  translateGraphicItem
} from '../../../core/shield';
import type { ShieldDrawDraft } from './interaction-draw';
import { buildSvgGraphicPreview } from './session-graphics';
import type { ShieldSessionStore } from './session-store';
import { graphicLayerDrawOrder, viewSideLayerAlpha } from './view-side';

export interface ShieldGraphicsRenderOpts {
  readonly lightTheme: boolean;
  readonly isPreview: boolean;
  readonly draggingGraphicId?: string | null;
  readonly graphicDragDeltaUm?: { readonly dxUm: IntUm; readonly dyUm: IntUm } | null;
  /** Parts being dragged (single part or group): their automatic silk labels follow the delta until drop (#75). */
  readonly draggedPartIds?: ReadonlySet<string> | null;
  readonly partDragDeltaUm?: { readonly dxUm: IntUm; readonly dyUm: IntUm } | null;
}

function getLayerColor(layer: ShieldLayerId, lightTheme: boolean, isPreview: boolean): string {
  if (isPreview) {
    if (layer === 'F.Cu') return '#1f8a57';
    if (layer === 'B.Cu') return '#135c3a';
    if (layer === 'F.SilkS') return '#f8fafc';
    if (layer === 'B.SilkS') return 'rgba(248, 250, 252, 0.35)';
    return '#86efac';
  }
  if (layer === 'F.Cu') return lightTheme ? '#dc2626' : '#f87171';
  if (layer === 'B.Cu') return lightTheme ? '#2563eb' : '#60a5fa';
  if (layer === 'F.SilkS') return lightTheme ? '#0f172a' : '#f1f5f9';
  if (layer === 'B.SilkS') return lightTheme ? '#4338ca' : '#a78bfa';
  return lightTheme ? '#15803d' : '#34d399';
}

function drawFlattenedGraphic(
  ctx: CanvasRenderingContext2D,
  item: ShieldGraphicItem,
  toScreen: (xUm: IntUm, yUm: IntUm) => { x: number; y: number },
  scalePxPerUm: number,
  color: string,
  alpha = 1
): void {
  const flat = flattenGraphicItem(item);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const poly of flat.filledPolygons) {
    if (poly.length < 3) continue;
    const p0 = toScreen(poly[0].xUm, poly[0].yUm);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < poly.length; i++) {
      const p = toScreen(poly[i].xUm, poly[i].yUm);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fill();
  }

  for (const seg of flat.segments) {
    const a = toScreen(seg.x1Um, seg.y1Um);
    const b = toScreen(seg.x2Um, seg.y2Um);
    ctx.lineWidth = Math.max(1.0, seg.widthUm * scalePxPerUm);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders all 5-layer `ShieldGraphicItem`s plus the automatic silkscreen labels (#75, WYSIWYG, not selectable)
 * onto the interactive 2D Shield PCB canvas respecting layer visibility, view-side dimming, selection and drag deltas.
 */
export function drawShieldGraphics2D(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  opts: ShieldGraphicsRenderOpts
): void {
  if (!store.doc) return;
  const autoLabels = store.board ? getAutoSilkscreenLabels(store.doc, store.board) : [];
  if (store.doc.graphics.length === 0 && autoLabels.length === 0) return;
  const scale = store.viewport.pxPerMm / 1000;
  const toScreen = (xUm: IntUm, yUm: IntUm) => store.worldToScreenPx(xUm, yUm);
  const selColor = opts.lightTheme ? '#0284c7' : '#38bdf8';
  const groupSet = new Set(store.groupSelection.graphicIds ?? []);

  // Draw the far side first, then the side facing the viewer & Edge.Cuts on top (#73 solder-side view)
  const order: ReadonlyArray<ShieldLayerId> = graphicLayerDrawOrder(store);
  for (const layer of order) {
    if (!opts.isPreview && !store.layerVisibility[layer]) continue;
    const color = getLayerColor(layer, opts.lightTheme, opts.isPreview);
    const layerAlpha = viewSideLayerAlpha(store, layer);

    for (const label of autoLabels) {
      if (label.layer !== layer) continue;
      const moving = Boolean(opts.partDragDeltaUm && opts.draggedPartIds?.has(label.partId));
      const item = autoSilkscreenLabelToGraphic(label);
      const shown = moving ? translateGraphicItem(item, opts.partDragDeltaUm!.dxUm, opts.partDragDeltaUm!.dyUm) : item;
      drawFlattenedGraphic(ctx, shown, toScreen, scale, color, (moving ? 0.72 : 1) * layerAlpha);
    }

    for (const raw of store.doc.graphics) {
      if (raw.layer !== layer) continue;
      const isDragging = opts.draggingGraphicId === raw.id && opts.graphicDragDeltaUm;
      const item = isDragging
        ? translateGraphicItem(raw, opts.graphicDragDeltaUm!.dxUm, opts.graphicDragDeltaUm!.dyUm)
        : raw;
      const isSelected = !opts.isPreview && (store.selectedGraphicId === raw.id || groupSet.has(raw.id));
      drawFlattenedGraphic(ctx, item, toScreen, scale, color, (isDragging ? 0.72 : 1) * layerAlpha);

      if (isSelected) {
        const b = getGraphicBoundsUm(item);
        const r = store.worldRectToScreenPx(b.minX, b.minY, b.maxX, b.maxY);
        ctx.save();
        ctx.strokeStyle = selColor;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(r.x - 4, r.y - 4, Math.max(8, r.w + 8), Math.max(8, r.h + 8));
        ctx.restore();
      }
    }
  }
}

/**
 * Renders live rubber-band geometry & dimension callouts for all 6 v2 drawing tools.
 */
export function drawActiveDrawDraft2D(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  draft: ShieldDrawDraft | null,
  lightTheme: boolean
): void {
  if (!draft || !store.doc) return;
  const scale = store.viewport.pxPerMm / 1000;
  const toScreen = (xUm: IntUm, yUm: IntUm) => store.worldToScreenPx(xUm, yUm);
  const cfg = store.drawConfig;
  const color = getLayerColor(cfg.layer, lightTheme, false);
  const unit = store.gridConfig.unit;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (draft.kind === 'place-ghost') {
    if (draft.tool === 'text' && cfg.textValue.trim()) {
      const ghost: ShieldGraphicItem = {
        id: '__txt_ghost__',
        layer: cfg.layer === 'Edge.Cuts' ? 'F.SilkS' : cfg.layer,
        kind: 'text',
        xUm: draft.cursor.xUm,
        yUm: draft.cursor.yUm,
        text: cfg.textValue.trim(),
        heightUm: cfg.textHeightUm,
        strokeWidthUm: cfg.textStrokeWidthUm,
        rotationDeg: cfg.textRotationDeg,
        align: cfg.textAlign,
        mirror: cfg.layer === 'B.SilkS' || cfg.layer === 'B.Cu'
      };
      drawFlattenedGraphic(ctx, ghost, toScreen, scale, color, 0.72);
    } else if (draft.tool === 'svg') {
      const ghost = buildSvgGraphicPreview(cfg, draft.cursor.xUm, draft.cursor.yUm);
      if (ghost) drawFlattenedGraphic(ctx, ghost, toScreen, scale, color, 0.72);
    }
    ctx.restore();
    return;
  }

  const drawBadge = (px: number, py: number, text: string): void => {
    ctx.save();
    ctx.font = '700 10px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(text).width + 10;
    ctx.fillStyle = lightTheme ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.fillRect(px - tw / 2, py - 18, tw, 16);
    ctx.strokeRect(px - tw / 2, py - 18, tw, 16);
    ctx.fillStyle = lightTheme ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px, py - 10);
    ctx.restore();
  };

  if (draft.kind === 'polygon' && draft.points.length > 0) {
    const pts: ReadonlyArray<PointUm> = [...draft.points, draft.cursor];
    const p0 = toScreen(pts[0].xUm, pts[0].yUm);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const p = toScreen(pts[i].xUm, pts[i].yUm);
      ctx.lineTo(p.x, p.y);
    }
    if (pts.length >= 3) {
      ctx.closePath();
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = Math.max(1.5, cfg.strokeWidthUm * scale);
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    // Closing vertex snap ring
    ctx.beginPath();
    ctx.arc(p0.x, p0.y, 5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (draft.kind === 'wire' && draft.points.length > 0) {
    const last = draft.points[draft.points.length - 1];
    const knee = build45PolylineUm(last.xUm, last.yUm, draft.cursor.xUm, draft.cursor.yUm, store.kneeMode).slice(1);
    const pts: ReadonlyArray<PointUm> = [...draft.points, ...knee];
    const p0 = toScreen(pts[0].xUm, pts[0].yUm);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < pts.length; i++) {
      const p = toScreen(pts[i].xUm, pts[i].yUm);
      ctx.lineTo(p.x, p.y);
    }
    ctx.lineWidth = Math.max(1.5, cfg.strokeWidthUm * scale);
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (draft.kind === 'circle') {
    const c = toScreen(draft.center.xUm, draft.center.yUm);
    const rUm = Math.round(distPointsUm(draft.center.xUm, draft.center.yUm, draft.cursor.xUm, draft.cursor.yUm));
    const rPx = Math.max(2, rUm * scale);
    ctx.beginPath();
    ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
    if (cfg.filled && cfg.layer !== 'Edge.Cuts') {
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = Math.max(1.5, cfg.strokeWidthUm * scale);
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    drawBadge(c.x, c.y - rPx - 4, `Ø ${formatShieldLength(rUm * 2, unit)} (R ${formatShieldLength(rUm, unit)})`);
  } else if (draft.kind === 'arc') {
    const anchors = draft.anchors;
    ctx.lineWidth = Math.max(1.5, cfg.strokeWidthUm * scale);
    ctx.setLineDash([5, 3]);
    if (anchors.length === 1) {
      const a = toScreen(anchors[0].xUm, anchors[0].yUm);
      const b = toScreen(draft.cursor.xUm, draft.cursor.yUm);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (anchors.length === 2) {
      const [a0, a1] = anchors;
      const solved =
        draft.mode === '3-point'
          ? solveArcFrom3PointsUm(a0, a1, draft.cursor)
          : {
              cxUm: a0.xUm,
              cyUm: a0.yUm,
              radiusUm: Math.round(distPointsUm(a0.xUm, a0.yUm, a1.xUm, a1.yUm)),
              startAngleDeg: ((Math.atan2(a1.yUm - a0.yUm, a1.xUm - a0.xUm) * 180) / Math.PI + 360) % 360,
              endAngleDeg: ((Math.atan2(draft.cursor.yUm - a0.yUm, draft.cursor.xUm - a0.xUm) * 180) / Math.PI + 360) % 360,
              ccw: false
            };
      if (solved && solved.radiusUm >= 50) {
        const arcPts = tessellateArcUm(solved.cxUm, solved.cyUm, solved.radiusUm, solved.startAngleDeg, solved.endAngleDeg, solved.ccw);
        if (arcPts.length >= 2) {
          const p0 = toScreen(arcPts[0].xUm, arcPts[0].yUm);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < arcPts.length; i++) {
            const p = toScreen(arcPts[i].xUm, arcPts[i].yUm);
            ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
          const curPx = toScreen(draft.cursor.xUm, draft.cursor.yUm);
          drawBadge(curPx.x, curPx.y - 6, `R ${formatShieldLength(solved.radiusUm, unit)}`);
        }
      }
    }
    ctx.setLineDash([]);
  }

  ctx.restore();
}

/**
 * Renders all `ShieldGraphicItem`s on a given `ShieldLayerId` (plus optional extra items such as the automatic
 * silkscreen labels) directly into a 3D PCB texture canvas (`viewer3d/pcb-texture.ts`, top/bottom copper & silk).
 */
export function drawLayerGraphicsToTexture(
  ctx: CanvasRenderingContext2D,
  doc: ShieldDocument,
  layer: ShieldLayerId,
  toX: (xUm: IntUm) => number,
  toY: (yUm: IntUm) => number,
  scaleUm: number,
  color: string,
  extraItems: ReadonlyArray<ShieldGraphicItem> = []
): void {
  const toScreen = (xUm: IntUm, yUm: IntUm) => ({ x: toX(xUm), y: toY(yUm) });
  for (const g of [...doc.graphics, ...extraItems]) {
    if (g.layer !== layer) continue;
    drawFlattenedGraphic(ctx, g, toScreen, scaleUm, color, 1);
  }
}
