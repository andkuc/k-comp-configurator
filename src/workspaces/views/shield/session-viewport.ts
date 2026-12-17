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
  type ResolvedPad,
  type ShieldGridConfig
} from '../../../core/shield';

export interface ShieldViewport {
  panXUm: number;
  panYUm: number;
  pxPerMm: number;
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
  canvasHeightCss: number
): ShieldViewport | null {
  if (!board.mechanical) return null;
  const padPx = 44;
  const ob = getOutlineBoundsUm(doc.outline.polygon);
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
  return {
    pxPerMm,
    panXUm: (minX + maxX) / 2 - (canvasWidthCss / 2 / pxPerMm) * 1000,
    panYUm: (minY + maxY) / 2 - (canvasHeightCss / 2 / pxPerMm) * 1000
  };
}

export function screenToWorldUm(vp: ShieldViewport, cssX: number, cssY: number): { xUm: IntUm; yUm: IntUm } {
  return {
    xUm: Math.round(vp.panXUm + (cssX / vp.pxPerMm) * 1000),
    yUm: Math.round(vp.panYUm + (cssY / vp.pxPerMm) * 1000)
  };
}

export function worldToScreenPx(vp: ShieldViewport, xUm: IntUm, yUm: IntUm): { x: number; y: number } {
  return {
    x: ((xUm - vp.panXUm) / 1000) * vp.pxPerMm,
    y: ((yUm - vp.panYUm) / 1000) * vp.pxPerMm
  };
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
