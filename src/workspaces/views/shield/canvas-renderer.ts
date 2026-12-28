// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// HiDPI Canvas 2D Renderer for 2-Layer Plug-In Shield PCB Editor (Refined CAD Mode & Realistic Soldermask Board Preview)
import type {
  FootprintDef,
  IntUm,
  PlacedShieldPart,
  PointUm
} from '../../../types';
import {
  collidingBodyIds,
  getFootprintDef,
  getPartCourtyardBoundsUm,
  mmToUm,
  parseStandoffFootprintId,
  resolveEffectiveOutline,
  transformLocalToWorldUm,
  type OutlineResizeHandle
} from '../../../core/shield';
import { formatKeepOutLabel, getShieldCanvasPalette, type ShieldCanvasPalette } from './canvas-palette';
import { drawActiveDrawDraft2D, drawShieldGraphics2D } from './graphics-renderer';
export { formatKeepOutLabel };
import { drawShieldGrid } from './grid-renderer';
import type { ShieldDrawDraft } from './interaction-draw';
import { drawOutlineResizeHandles } from './outline-handles';
import { getOverlayPalette } from './overlay-palette';
import {
  drawCopperPours,
  drawDrcMarkers,
  drawLiveRouteAndAStar,
  drawRatsnest,
  drawTracesAndVias
} from './overlay-renderer';
import { drawStandoff2D } from './standoff-renderer';
import { drawShieldToolOverlays } from './tool-overlay-renderer';
import type { ShieldSessionStore } from './session-store';
import { partSideDrawRank, viewSideLayerAlpha } from './view-side';
import { drawPourLabels, drawZoneOutlines } from './zone-renderer';

export interface ShieldRenderState {
  lightTheme: boolean;
  ghostWorldUm?: { xUm: IntUm; yUm: IntUm } | null;
  ghostRotationDeg?: number;
  draggingPartId?: string | null;
  dragPreviewPosUm?: { xUm: IntUm; yUm: IntUm } | null;
  activeOutlineHandle?: OutlineResizeHandle | null;
  hoveredOutlineHandle?: OutlineResizeHandle | null;
  groupBoxUm?: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm } | null;
  groupDragDeltaUm?: { dxUm: IntUm; dyUm: IntUm } | null;
  activeRulerUm?: { x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm } | null;
  drawDraft?: ShieldDrawDraft | null;
  draggingGraphicId?: string | null;
  graphicDragDeltaUm?: { dxUm: IntUm; dyUm: IntUm } | null;
}

function tracePolygon(ctx: CanvasRenderingContext2D, store: ShieldSessionStore, pts: ReadonlyArray<PointUm>): void {
  if (pts.length < 2) return;
  const p0 = store.worldToScreenPx(pts[0].xUm, pts[0].yUm);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  for (let i = 1; i < pts.length; i++) {
    const p = store.worldToScreenPx(pts[i].xUm, pts[i].yUm);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function drawPart(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  part: PlacedShieldPart,
  fp: FootprintDef,
  pal: ShieldCanvasPalette,
  opts: { isSelected: boolean; isHovered: boolean; hasCollision: boolean; isPreview: boolean; lightTheme: boolean; ghost?: boolean }
): void {
  const scale = store.viewport.pxPerMm / 1000;
  const activeNet = store.routeDraft?.netId || store.hoveredNetId || null;
  ctx.save();
  if (opts.ghost) ctx.globalAlpha = 0.58;

  // Courtyard (hidden in realistic Board Preview unless selected/colliding)
  if ((!opts.isPreview && store.showCourtyards) || opts.isSelected || opts.hasCollision) {
    const c = fp.courtyardUm;
    const pts = [
      transformLocalToWorldUm(c.xUm, c.yUm, part),
      transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm, part),
      transformLocalToWorldUm(c.xUm + c.widthUm, c.yUm + c.heightUm, part),
      transformLocalToWorldUm(c.xUm, c.yUm + c.heightUm, part)
    ];
    tracePolygon(ctx, store, pts);
    ctx.strokeStyle = opts.hasCollision ? pal.collision : (opts.isSelected ? pal.selection : pal.courtyard);
    ctx.lineWidth = opts.isSelected || opts.hasCollision ? 2 : 1;
    ctx.setLineDash(opts.isSelected || opts.hasCollision ? [] : [3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Silkscreen primitives (respects F.SilkS / B.SilkS layer visibility in CAD mode)
  const silkLayer = part.side === 'top' ? 'F.SilkS' : 'B.SilkS';
  const baseAlpha = ctx.globalAlpha;
  if (opts.isPreview || store.layerVisibility[silkLayer]) {
    ctx.globalAlpha = baseAlpha * viewSideLayerAlpha(store, silkLayer);
    ctx.strokeStyle = part.side === 'top' ? pal.silkTop : pal.silkBottom;
    ctx.lineWidth = Math.max(1.1, 170 * scale);
    for (const s of fp.silkscreen) {
      if (s.kind === 'line') {
        const a = transformLocalToWorldUm(s.x1Um, s.y1Um, part);
        const b = transformLocalToWorldUm(s.x2Um, s.y2Um, part);
        const pa = store.worldToScreenPx(a.xUm, a.yUm);
        const pb = store.worldToScreenPx(b.xUm, b.yUm);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      } else if (s.kind === 'rect') {
        const pts = [
          transformLocalToWorldUm(s.xUm, s.yUm, part),
          transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm, part),
          transformLocalToWorldUm(s.xUm + s.widthUm, s.yUm + s.heightUm, part),
          transformLocalToWorldUm(s.xUm, s.yUm + s.heightUm, part)
        ];
        tracePolygon(ctx, store, pts);
        ctx.stroke();
      } else if (s.kind === 'circle') {
        const ctr = transformLocalToWorldUm(s.cxUm, s.cyUm, part);
        const sc = store.worldToScreenPx(ctr.xUm, ctr.yUm);
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, Math.max(1.5, s.rUm * scale), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // Pads, drills, net highlight & pad names of the selected part (printed pinout = WYSIWYG silk labels, #75)
  ctx.globalAlpha = baseAlpha;
  const smdAlpha = baseAlpha * viewSideLayerAlpha(store, part.side === 'top' ? 'F.Cu' : 'B.Cu');
  const showPinNames = store.viewport.pxPerMm >= 3.2 && opts.isSelected;
  for (const pad of fp.pads) {
    if (!opts.isPreview && pad.kind === 'smd') {
      const smdLayer = part.side === 'top' ? 'F.Cu' : 'B.Cu';
      if (!store.layerVisibility[smdLayer]) continue;
    }
    const wp = transformLocalToWorldUm(pad.xUm, pad.yUm, part);
    const sp = store.worldToScreenPx(wp.xUm, wp.yUm);
    const pw = Math.max(2.4, pad.widthUm * scale);
    const ph = Math.max(2.4, pad.heightUm * scale);
    const padNet = part.padNets[pad.id] || '';
    const isNetHi = Boolean(activeNet && padNet === activeNet);
    ctx.globalAlpha = pad.kind === 'smd' ? smdAlpha : baseAlpha;

    if (pad.kind === 'npth') {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(2, (pad.drillUm || 3200) * 0.5 * scale), 0, Math.PI * 2);
      ctx.fillStyle = pal.drillHole;
      ctx.fill();
      ctx.strokeStyle = pal.silkTop;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      continue;
    }

    if (isNetHi) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(pw, ph) / 2 + 3.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.fill();
      ctx.strokeStyle = pal.netHighlight;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.fillStyle =
      opts.isPreview
        ? pal.padGold
        : pad.kind === 'tht'
          ? pal.padGold
          : (part.side === 'top' ? pal.copperTop : pal.copperBottom);
    if (pad.shape === 'rect' || pad.shape === 'roundrect') {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate((store.screenRotationDeg(part.rotationDeg) * Math.PI) / 180);
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, pw / 2, 0, Math.PI * 2);
      ctx.fill();
    }

    if (pad.drillUm) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(1.1, pad.drillUm * 0.5 * scale), 0, Math.PI * 2);
      ctx.fillStyle = pal.drillHole;
      ctx.fill();
    }

    // Editor aid: pad name of the selected part (e.g. D2, 5V, GND, SDA)
    if (showPinNames && pad.name) {
      const shortPin = pad.name.replace(/^GPIO/, 'G').slice(0, 5);
      ctx.font = `700 ${Math.max(7.5, Math.min(9.5, store.viewport.pxPerMm * 1.15))}px ui-monospace, Consolas, monospace`;
      ctx.fillStyle = isNetHi ? pal.netHighlight : pal.pinLabel;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(shortPin, sp.x, sp.y + ph / 2 + 2);
    }
  }

  ctx.globalAlpha = baseAlpha;
  // High-contrast 2D Standoff / Spacer body drawn crisply on top of mounting-hole pads
  if (part.standoff) {
    drawStandoff2D(ctx, store, part, opts.lightTheme, opts.isPreview);
  }

  // Editor aids on mechanical parts only (🔒, standoff size); RefDes & values are WYSIWYG silk labels (#75)
  const stTag = part.standoff ? `${part.standoff.form === 'hex' ? '⬡' : '◯'} ${part.standoff.thread}×${part.standoff.lengthMm}` : '';
  const tag = [part.locked ? '🔒' : '', stTag].filter(Boolean).join(' ');
  if (!opts.isPreview && tag && store.viewport.pxPerMm >= 3.0) {
    const cb = getPartCourtyardBoundsUm(part, fp);
    const lblPt = store.worldToScreenPx(Math.round((cb.minX + cb.maxX) / 2), cb.minY);
    ctx.font = `700 ${Math.max(9, Math.min(11.5, store.viewport.pxPerMm * 1.4))}px ui-monospace, Consolas, monospace`;
    ctx.fillStyle = opts.hasCollision ? pal.collision : (opts.isSelected ? pal.selection : pal.label);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(tag, lblPt.x, lblPt.y - 3);
  }

  ctx.restore();
}

export function renderShieldCanvas2D(
  canvas: HTMLCanvasElement,
  store: ShieldSessionStore,
  renderState: ShieldRenderState
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || !store.doc || !store.board?.mechanical) return;

  const dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
  const widthCss = Math.max(1, canvas.clientWidth || 800);
  const heightCss = Math.max(1, canvas.clientHeight || 520);
  const targetW = Math.round(widthCss * dpr);
  const targetH = Math.round(heightCss * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  const isPreview = store.canvasStyle === 'preview';
  const pal = getShieldCanvasPalette(renderState.lightTheme, isPreview);

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, widthCss, heightCss);
  drawShieldGrid(ctx, store, widthCss, heightCss, renderState.lightTheme, isPreview);

  const mech = store.board.mechanical;

  // 1. Base-board X-Ray ghost outline & human-readable Keep-Out zones
  if (store.showXRay && !isPreview) {
    const basePoly: PointUm[] = [
      { xUm: 0, yUm: 0 },
      { xUm: mmToUm(mech.widthMm), yUm: 0 },
      { xUm: mmToUm(mech.widthMm), yUm: mmToUm(mech.heightMm) },
      { xUm: 0, yUm: mmToUm(mech.heightMm) }
    ];
    tracePolygon(ctx, store, basePoly);
    ctx.fillStyle = pal.baseOutlineFill;
    ctx.fill();
    ctx.strokeStyle = pal.baseOutlineStroke;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const bTop = store.worldToScreenPx(mmToUm(mech.widthMm / 2), 0);
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = pal.baseOutlineStroke;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${store.board.shortName} (${mech.widthMm} × ${mech.heightMm} mm)`, bTop.x, bTop.y - 4);
  }

  if (store.showKeepOuts && !isPreview && mech.keepOutZones?.length) {
    for (const z of mech.keepOutZones) {
      const r = store.worldRectToScreenPx(mmToUm(z.xMm), mmToUm(z.yMm), mmToUm(z.xMm + z.widthMm), mmToUm(z.yMm + z.heightMm));
      const p0 = { x: r.x, y: r.y };
      const wPx = r.w;
      const hPx = r.h;
      ctx.fillStyle =
        z.kind === 'copper' ? pal.keepoutCopper : (z.kind === 'height' ? pal.keepoutHeight : pal.keepoutAccess);
      ctx.fillRect(p0.x, p0.y, wPx, hPx);
      ctx.strokeStyle = pal.baseOutlineStroke;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(p0.x, p0.y, wPx, hPx);
      ctx.setLineDash([]);
      if (wPx > 36 && hPx > 14) {
        ctx.font = '600 9px ui-sans-serif, system-ui, sans-serif';
        ctx.fillStyle = pal.baseOutlineStroke;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatKeepOutLabel(z.id), p0.x + wPx / 2, p0.y + hPx / 2);
      }
    }
  }

  // 2. Effective Shield PCB Outline & Cutouts (includes closed user Edge.Cuts cutouts & custom outline mode)
  const effOutline = resolveEffectiveOutline(store.doc).outline;
  tracePolygon(ctx, store, effOutline.polygon);
  ctx.fillStyle = pal.shieldFill;
  ctx.fill();
  if (isPreview || store.layerVisibility['Edge.Cuts']) {
    ctx.strokeStyle = pal.shieldStroke;
    ctx.lineWidth = isPreview ? 2.6 : 2.2;
    ctx.stroke();
  }

  for (const cut of effOutline.cutouts) {
    tracePolygon(ctx, store, cut.polygon);
    ctx.fillStyle = pal.cutoutFill;
    ctx.fill();
    if (isPreview || store.layerVisibility['Edge.Cuts']) {
      ctx.strokeStyle = pal.cutoutStroke;
      ctx.lineWidth = 1.4;
      ctx.setLineDash(isPreview ? [] : [5, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // 2b. Copper Pours & Routed Traces / Vias
  const ovPal = getOverlayPalette(renderState.lightTheme, isPreview);
  drawCopperPours(ctx, store, ovPal);
  drawPourLabels(ctx, store, ovPal);
  drawTracesAndVias(ctx, store, ovPal);

  // 3. Collision lookup set
  const collidingIds = collidingBodyIds(store.assembly);

  // 4. Placed parts (far side first, #73; then base headers before discrete parts)
  const ordered = [...store.doc.parts].sort(
    (a, b) =>
      partSideDrawRank(store, a.side) - partSideDrawRank(store, b.side) ||
      Number(Boolean(b.locked)) - Number(Boolean(a.locked))
  );
  for (const rawPart of ordered) {
    const fp = getFootprintDef(rawPart.footprintId);
    if (!fp) continue;
    const part =
      renderState.draggingPartId === rawPart.id && renderState.dragPreviewPosUm
        ? { ...rawPart, xUm: renderState.dragPreviewPosUm.xUm, yUm: renderState.dragPreviewPosUm.yUm }
        : rawPart;
    drawPart(ctx, store, part, fp, pal, {
      isSelected: store.selectedPartId === part.id,
      isHovered: store.hoveredPartId === part.id,
      hasCollision: collidingIds.has(part.id),
      isPreview,
      lightTheme: renderState.lightTheme
    });
  }

  // 5. Overlays (Ratsnest, Live Route, A* Assist, Generic 5-Layer Graphics & DRC Markers)
  if (!isPreview) {
    drawRatsnest(ctx, store, ovPal);
    drawLiveRouteAndAStar(ctx, store, ovPal);
    drawDrcMarkers(ctx, store, ovPal);
    drawZoneOutlines(ctx, store, ovPal);
  }
  const dragPart = renderState.draggingPartId ? store.doc.parts.find((p) => p.id === renderState.draggingPartId) : undefined;
  const groupDrag = !dragPart && renderState.groupDragDeltaUm ? renderState.groupDragDeltaUm : null;
  drawShieldGraphics2D(ctx, store, {
    lightTheme: renderState.lightTheme,
    isPreview,
    draggingGraphicId: renderState.draggingGraphicId,
    graphicDragDeltaUm: renderState.graphicDragDeltaUm,
    draggedPartIds: dragPart ? new Set([dragPart.id]) : groupDrag ? new Set(store.groupSelection.partIds) : null,
    partDragDeltaUm:
      dragPart && renderState.dragPreviewPosUm
        ? { dxUm: renderState.dragPreviewPosUm.xUm - dragPart.xUm, dyUm: renderState.dragPreviewPosUm.yUm - dragPart.yUm }
        : groupDrag
  });
  if (!isPreview) {
    drawActiveDrawDraft2D(ctx, store, renderState.drawDraft ?? null, renderState.lightTheme);
  }

  // 5b. Interactive Board Edge & Corner Resize Handles (in Place phase) + v1b Tool Overlays
  drawOutlineResizeHandles(
    ctx,
    store,
    renderState.activeOutlineHandle ?? null,
    renderState.hoveredOutlineHandle ?? null,
    renderState.lightTheme
  );
  drawShieldToolOverlays(ctx, store, {
    lightTheme: renderState.lightTheme,
    isPreview,
    groupBoxUm: renderState.groupBoxUm,
    groupDragDeltaUm: renderState.groupDragDeltaUm,
    activeRulerUm: renderState.activeRulerUm
  });

  // 6. Placement ghost preview
  if (store.placingFootprintId && renderState.ghostWorldUm) {
    const fp = getFootprintDef(store.placingFootprintId);
    if (fp) {
      const ghostStandoff = parseStandoffFootprintId(fp.id) || undefined;
      const ghostPart: PlacedShieldPart = {
        id: '__ghost__',
        refDes: `${fp.refPrefix}?`,
        footprintId: fp.id,
        valueLabel: '',
        xUm: renderState.ghostWorldUm.xUm,
        yUm: renderState.ghostWorldUm.yUm,
        rotationDeg: renderState.ghostRotationDeg ?? 0,
        side: ghostStandoff ? (store.doc.outline.topology === 'top-shield' ? 'bottom' : 'top') : store.activeSide,
        padNets: {},
        ...(ghostStandoff ? { standoff: ghostStandoff } : {})
      };
      drawPart(ctx, store, ghostPart, fp, pal, {
        isSelected: true,
        isHovered: false,
        hasCollision: false,
        isPreview,
        lightTheme: renderState.lightTheme,
        ghost: true
      });
    }
  }

  ctx.restore();
}
