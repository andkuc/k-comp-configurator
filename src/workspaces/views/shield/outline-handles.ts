// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive 2D Canvas Edge & Corner Resize Handles + Live Dimension HUD for Flexible Shield Outline Editing
import { getEditableBaseRectUm, type OutlineResizeHandle } from '../../../core/shield';
import type { ShieldSessionStore } from './session-store';

export function isOutlineResizeEnabled(store: ShieldSessionStore): boolean {
  return (
    Boolean(store.doc) &&
    (store.doc?.outline.mode ?? 'parametric') === 'parametric' &&
    store.viewMode === '2d' &&
    store.phase === 'place' &&
    store.toolMode === 'select' &&
    !store.placingFootprintId &&
    !store.routeDraft
  );
}

export function getOutlineHandleCursor(handle: OutlineResizeHandle | null, mirrored = false): string {
  if (!handle) return '';
  if (handle === 'n' || handle === 's') return 'ns-resize';
  if (handle === 'e' || handle === 'w') return 'ew-resize';
  // In the mirrored solder-side view (#73) the world nw/se corners appear at the top-right/bottom-left
  if (handle === 'nw' || handle === 'se') return mirrored ? 'nesw-resize' : 'nwse-resize';
  return mirrored ? 'nwse-resize' : 'nesw-resize';
}

/**
 * Hit-tests the 4 corners and 4 edges of the Shield's editable outer rectangle in CSS canvas pixels.
 * The tolerances (px) fit a mouse; the touch host brings wider ones (#96).
 */
export function hitTestOutlineHandle(
  store: ShieldSessionStore,
  cssX: number,
  cssY: number,
  cornerTol = 11,
  edgeTol = 8
): OutlineResizeHandle | null {
  if (!store.doc || !isOutlineResizeEnabled(store)) return null;
  const r = getEditableBaseRectUm(store.doc.outline);
  const tl = store.worldToScreenPx(r.minX, r.minY);
  const br = store.worldToScreenPx(r.maxX, r.maxY);

  const corners: ReadonlyArray<{ id: OutlineResizeHandle; x: number; y: number }> = [
    { id: 'nw', x: tl.x, y: tl.y },
    { id: 'ne', x: br.x, y: tl.y },
    { id: 'sw', x: tl.x, y: br.y },
    { id: 'se', x: br.x, y: br.y }
  ];
  for (const c of corners) {
    if (Math.hypot(cssX - c.x, cssY - c.y) <= cornerTol) return c.id;
  }

  // Corners keep their world meaning; only the screen spans are normalized (x is reversed when mirrored, #73)
  const inX = cssX >= Math.min(tl.x, br.x) - edgeTol && cssX <= Math.max(tl.x, br.x) + edgeTol;
  const inY = cssY >= Math.min(tl.y, br.y) - edgeTol && cssY <= Math.max(tl.y, br.y) + edgeTol;
  if (inX && Math.abs(cssY - tl.y) <= edgeTol) return 'n';
  if (inX && Math.abs(cssY - br.y) <= edgeTol) return 's';
  if (inY && Math.abs(cssX - tl.x) <= edgeTol) return 'w';
  if (inY && Math.abs(cssX - br.x) <= edgeTol) return 'e';
  return null;
}

/**
 * Draws subtle, crisp edge/corner resize handles and a live `W × H mm` dimension pill on the 2D Shield canvas.
 */
export function drawOutlineResizeHandles(
  ctx: CanvasRenderingContext2D,
  store: ShieldSessionStore,
  activeHandle: OutlineResizeHandle | null,
  hoveredHandle: OutlineResizeHandle | null,
  lightTheme: boolean
): void {
  if (!store.doc || !isOutlineResizeEnabled(store)) return;
  const r = getEditableBaseRectUm(store.doc.outline);
  const tl = store.worldToScreenPx(r.minX, r.minY);
  const br = store.worldToScreenPx(r.maxX, r.maxY);
  const midX = (tl.x + br.x) / 2;
  const midY = (tl.y + br.y) / 2;

  ctx.save();

  // Subtle dashed outer guide frame when actively resizing or when outline has notched cutouts
  if (activeHandle || hoveredHandle || store.doc.outline.polygon.length > 4) {
    ctx.strokeStyle = activeHandle ? '#38bdf8' : (lightTheme ? 'rgba(2, 132, 199, 0.42)' : 'rgba(56, 189, 248, 0.36)');
    ctx.lineWidth = activeHandle ? 1.5 : 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    ctx.setLineDash([]);
  }

  const idleFill = lightTheme ? '#f8fafc' : '#0f172a';
  const idleStroke = lightTheme ? '#0284c7' : '#38bdf8';
  const activeFill = '#38bdf8';
  const activeStroke = '#ffffff';

  const drawHandleRect = (id: OutlineResizeHandle, cx: number, cy: number, w: number, h: number): void => {
    const isHi = activeHandle === id || hoveredHandle === id;
    ctx.fillStyle = isHi ? activeFill : idleFill;
    ctx.strokeStyle = isHi ? activeStroke : idleStroke;
    ctx.lineWidth = isHi ? 2 : 1.4;
    ctx.beginPath();
    ctx.rect(cx - w / 2, cy - h / 2, w, h);
    ctx.fill();
    ctx.stroke();
  };

  // 4 edge midpoint bars
  drawHandleRect('n', midX, tl.y, 18, 6);
  drawHandleRect('s', midX, br.y, 18, 6);
  drawHandleRect('w', tl.x, midY, 6, 18);
  drawHandleRect('e', br.x, midY, 6, 18);

  // 4 corner squares
  drawHandleRect('nw', tl.x, tl.y, 8, 8);
  drawHandleRect('ne', br.x, tl.y, 8, 8);
  drawHandleRect('sw', tl.x, br.y, 8, 8);
  drawHandleRect('se', br.x, br.y, 8, 8);

  // Live W × H mm dimension badge during drag or hover
  const focus = activeHandle || hoveredHandle;
  if (focus) {
    const wMm = ((r.maxX - r.minX) / 1000).toFixed(1);
    const hMm = ((r.maxY - r.minY) / 1000).toFixed(1);
    const label = `${wMm} × ${hMm} mm`;
    ctx.font = '700 11px ui-monospace, Consolas, monospace';
    const tw = ctx.measureText(label).width + 14;
    const th = 22;
    const bx = Math.max(8, midX - tw / 2);
    const by = Math.max(8, tl.y - th - 10);

    ctx.fillStyle = lightTheme ? 'rgba(15, 23, 42, 0.90)' : 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.rect(bx, by, tw, th);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + tw / 2, by + th / 2);
  }

  ctx.restore();
}
