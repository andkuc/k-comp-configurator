// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Viewport Transforms, Copper/Pad Hit-Testing & Local Grid Persistence Helpers for ShieldSessionStore
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  ShieldDocument,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import {
  DEFAULT_SHIELD_GRID_CONFIG,
  SHIELD_GRID_STORAGE_KEY,
  distPointsUm,
  getOutlineBoundsUm,
  mmToUm,
  normalizeGridConfig,
  pointToSegmentDistUm,
  resolveEffectiveOutline,
  type ResolvedPad,
  type ShieldGridConfig
} from '../../../core/shield';

export interface ShieldViewport {
  panXUm: number;
  panYUm: number;
  pxPerMm: number;
  /**
   * Solder-side view (#73): world x is mirrored around this vertical line (the board's centre);
   * `null`/absent = normal top view. Pan is kept in view space, so pan & zoom math is unchanged.
   */
  mirrorAxisXUm?: number | null;
}

/** Maps world x to view x (and back: the mirror is its own inverse). */
function viewXUm(vp: ShieldViewport, xUm: number): number {
  return vp.mirrorAxisXUm == null ? xUm : 2 * vp.mirrorAxisXUm - xUm;
}

export function loadPersistedGridConfig(): ShieldGridConfig {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SHIELD_GRID_STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_SHIELD_GRID_CONFIG };
    return normalizeGridConfig(JSON.parse(raw) as Partial<ShieldGridConfig>);
  } catch {
    return { ...DEFAULT_SHIELD_GRID_CONFIG };
  }
}

export function savePersistedGridConfig(cfg: ShieldGridConfig): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SHIELD_GRID_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore private-mode or quota errors
  }
}

export function computeFitViewport(
  board: BoardProfile,
  doc: ShieldDocument,
  canvasWidthCss: number,
  canvasHeightCss: number,
  mirrorAxisXUm: number | null = null,
  padPx = 44
): ShieldViewport | null {
  if (!board.mechanical) return null;
  const ob = getOutlineBoundsUm(resolveEffectiveOutline(doc).outline.polygon);
  const minX = Math.min(0, ob.minX);
  const minY = Math.min(0, ob.minY);
  const maxX = Math.max(mmToUm(board.mechanical.widthMm), ob.maxX);
  const maxY = Math.max(mmToUm(board.mechanical.heightMm), ob.maxY);
  const wMm = Math.max(20, (maxX - minX) / 1000);
  const hMm = Math.max(20, (maxY - minY) / 1000);
  const pxPerMm = Math.max(
    1.5,
    Math.min(
      18,
      Math.min(Math.max(120, canvasWidthCss - padPx * 2) / wMm, Math.max(120, canvasHeightCss - padPx * 2) / hMm)
    )
  );
  const vp: ShieldViewport = { pxPerMm, panXUm: 0, panYUm: 0, mirrorAxisXUm };
  centerViewportOn(vp, (minX + maxX) / 2, (minY + maxY) / 2, canvasWidthCss, canvasHeightCss);
  return vp;
}

export function screenToWorldUm(vp: ShieldViewport, cssX: number, cssY: number): { xUm: IntUm; yUm: IntUm } {
  return {
    xUm: Math.round(viewXUm(vp, vp.panXUm + (cssX / vp.pxPerMm) * 1000)),
    yUm: Math.round(vp.panYUm + (cssY / vp.pxPerMm) * 1000)
  };
}

export function worldToScreenPx(vp: ShieldViewport, xUm: IntUm, yUm: IntUm): { x: number; y: number } {
  return {
    x: ((viewXUm(vp, xUm) - vp.panXUm) / 1000) * vp.pxPerMm,
    y: ((yUm - vp.panYUm) / 1000) * vp.pxPerMm
  };
}

/** Screen rectangle of a world-space box, normalized so `w`/`h` stay positive in the mirrored view. */
export function worldRectToScreenPx(
  vp: ShieldViewport,
  minXUm: number,
  minYUm: number,
  maxXUm: number,
  maxYUm: number
): { x: number; y: number; w: number; h: number } {
  const a = worldToScreenPx(vp, minXUm, minYUm);
  const b = worldToScreenPx(vp, maxXUm, maxYUm);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Puts the world point at the centre of the canvas. */
export function centerViewportOn(vp: ShieldViewport, xUm: number, yUm: number, canvasWidthCss: number, canvasHeightCss: number): void {
  vp.panXUm = viewXUm(vp, xUm) - (canvasWidthCss / 2 / vp.pxPerMm) * 1000;
  vp.panYUm = yUm - (canvasHeightCss / 2 / vp.pxPerMm) * 1000;
}

/** Zooms in on a world-space box (#96): centred, with room around it. Never further out than now, unless the box needs it. */
export function zoomViewportToRect(
  vp: ShieldViewport,
  box: { minX: number; minY: number; maxX: number; maxY: number },
  canvasWidthCss: number,
  canvasHeightCss: number
): void {
  const wMm = Math.max(1, (box.maxX - box.minX) / 1000);
  const hMm = Math.max(1, (box.maxY - box.minY) / 1000);
  const fit = Math.min(canvasWidthCss / wMm, canvasHeightCss / hMm);
  vp.pxPerMm = Math.max(1.2, Math.min(28, fit * 0.8, Math.max(vp.pxPerMm, fit * 0.4)));
  centerViewportOn(vp, (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, canvasWidthCss, canvasHeightCss);
}

/** Zooms by `factor` while the world point under the canvas position (cssX, cssY) stays put. */
export function zoomViewportAt(vp: ShieldViewport, cssX: number, cssY: number, factor: number): void {
  const before = screenToWorldUm(vp, cssX, cssY);
  vp.pxPerMm = Math.max(1.2, Math.min(28, vp.pxPerMm * factor));
  vp.panXUm = viewXUm(vp, before.xUm) - (cssX / vp.pxPerMm) * 1000;
  vp.panYUm = before.yUm - (cssY / vp.pxPerMm) * 1000;
}

/** Switches the solder-side mirror on (axis) or off (`null`); the world point at the canvas centre stays there. */
export function setViewportMirror(vp: ShieldViewport, mirrorAxisXUm: number | null, canvasWidthCss: number, canvasHeightCss: number): void {
  const center = screenToWorldUm(vp, canvasWidthCss / 2, canvasHeightCss / 2);
  vp.mirrorAxisXUm = mirrorAxisXUm;
  centerViewportOn(vp, center.xUm, center.yUm, canvasWidthCss, canvasHeightCss);
}

export function hitTestPadInList(
  pads: ReadonlyArray<ResolvedPad>,
  xUm: IntUm,
  yUm: IntUm
): ResolvedPad | null {
  let best: ResolvedPad | null = null;
  let bestD = 1200;
  for (const pad of pads) {
    const r = Math.max(pad.widthUm, pad.heightUm) / 2 + 300;
    const d = distPointsUm(xUm, yUm, pad.xUm, pad.yUm);
    if (d <= r && d < bestD) {
      best = pad;
      bestD = d;
    }
  }
  return best;
}

export function hitTestCopperInDoc(
  doc: ShieldDocument,
  activeLayer: CopperLayerId,
  xUm: IntUm,
  yUm: IntUm
): { kind: 'via'; via: ShieldVia } | { kind: 'trace'; trace: ShieldTraceSegment } | null {
  for (const v of doc.vias) {
    if (distPointsUm(xUm, yUm, v.xUm, v.yUm) <= Math.max(600, v.diameterUm / 2 + 250)) {
      return { kind: 'via', via: v };
    }
  }
  const ordered = [...doc.traces].sort((a, b) => Number(b.layer === activeLayer) - Number(a.layer === activeLayer));
  for (const tr of ordered) {
    if (pointToSegmentDistUm(xUm, yUm, tr.x1Um, tr.y1Um, tr.x2Um, tr.y2Um) <= Math.max(450, tr.widthUm / 2 + 250)) {
      return { kind: 'trace', trace: tr };
    }
  }
  return null;
}
