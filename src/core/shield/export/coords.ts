// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Cartesian Manufacturing Coordinate Frame (Bottom-Left First-Quadrant Origin) & Minimal Stroke Font
import type { IntUm, PointUm, ShieldDocument } from '../../../types';
import { resolveEffectiveOutline } from '../edge-cuts';
import { getOutlineBoundsUm, type RectBoundsUm } from '../model';

export interface FabFrame {
  readonly bounds: RectBoundsUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly widthMm: number;
  readonly heightMm: number;
}

export function createFabFrame(doc: ShieldDocument): FabFrame {
  const eff = resolveEffectiveOutline(doc).outline;
  const bounds = getOutlineBoundsUm(eff.polygon);
  const widthUm = Math.max(1000, bounds.maxX - bounds.minX);
  const heightUm = Math.max(1000, bounds.maxY - bounds.minY);
  return {
    bounds,
    widthUm,
    heightUm,
    widthMm: Number((widthUm / 1000).toFixed(3)),
    heightMm: Number((heightUm / 1000).toFixed(3))
  };
}

/**
 * Converts Shield screen-Y-down coordinates (`IntUm`, negative coords allowed on Wing Carriers)
 * into first-quadrant Cartesian PCB coordinates (`X >= 0`, `Y >= 0`, Y pointing UP) shared
 * identically by Gerber RS-274X, Excellon PTH/NPTH, and Pick-and-Place CPL.
 */
export function toFabCoordsUm(xUm: IntUm, yUm: IntUm, frame: FabFrame): PointUm {
  return {
    xUm: Math.round(xUm - frame.bounds.minX),
    yUm: Math.round(frame.bounds.maxY - yUm)
  };
}

/** Converts screen-Y-down CW rotation into standard Cartesian CCW rotation in [0, 360). */
export function toFabRotationDeg(rotationDeg: number): number {
  const norm = ((360 - (rotationDeg % 360)) + 360) % 360;
  return norm === 360 ? 0 : norm;
}

export function sanitizeFabSlug(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'kcomp-shield';
}

export function toFabPolygon(poly: ReadonlyArray<PointUm>, frame: FabFrame): PointUm[] {
  return poly.map((p) => toFabCoordsUm(p.xUm, p.yUm, frame));
}

// Compact uppercase 4×6 vector stroke glyph segments [x1, y1, x2, y2] in [0..4] x [0..6] (Y-up)
const STROKE_GLYPHS: Readonly<Record<string, ReadonlyArray<readonly [number, number, number, number]>>> = {
  A: [[0, 0, 2, 6], [2, 6, 4, 0], [1, 2, 3, 2]],
  B: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [0, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  C: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1]],
  D: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 4], [4, 4, 4, 2], [4, 2, 3, 0], [3, 0, 0, 0]],
  E: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [0, 3, 3, 3]],
  F: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 3, 3, 3]],
  G: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0], [4, 0, 4, 3], [4, 3, 2, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  I: [[1, 6, 3, 6], [2, 6, 2, 0], [1, 0, 3, 0]],
  J: [[1, 6, 4, 6], [3, 6, 3, 1], [3, 1, 2, 0], [2, 0, 1, 0], [1, 0, 0, 1]],
  K: [[0, 0, 0, 6], [4, 6, 0, 3], [0, 3, 4, 0]],
  L: [[0, 6, 0, 0], [0, 0, 4, 0]],
  M: [[0, 0, 0, 6], [0, 6, 2, 3], [2, 3, 4, 6], [4, 6, 4, 0]],
  N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
  O: [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6]],
  P: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3]],
  Q: [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6], [2, 2, 4, 0]],
  R: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3], [2, 3, 4, 0]],
  S: [[4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 1, 3], [1, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]],
  U: [[0, 6, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 6]],
  V: [[0, 6, 2, 0], [2, 0, 4, 6]],
  W: [[0, 6, 1, 0], [1, 0, 2, 3], [2, 3, 3, 0], [3, 0, 4, 6]],
  X: [[0, 6, 4, 0], [0, 0, 4, 6]],
  Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]],
  Z: [[0, 6, 4, 6], [4, 6, 0, 0], [0, 0, 4, 0]],
  '0': [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 5], [0, 5, 1, 6], [0, 1, 4, 5]],
  '1': [[1, 5, 2, 6], [2, 6, 2, 0], [1, 0, 3, 0]],
  '2': [[0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 0, 0], [0, 0, 4, 0]],
  '3': [[0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [1, 3, 3, 3], [3, 3, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '4': [[0, 6, 0, 3], [0, 3, 4, 3], [3, 6, 3, 0]],
  '5': [[4, 6, 0, 6], [0, 6, 0, 3], [0, 3, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '6': [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 2], [4, 2, 3, 3], [3, 3, 0, 3]],
  '7': [[0, 6, 4, 6], [4, 6, 1, 0]],
  '8': [[1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 3, 3], [3, 3, 1, 3], [1, 3, 0, 5], [0, 5, 1, 6], [1, 3, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 3, 3]],
  '9': [[4, 3, 1, 3], [1, 3, 0, 4], [0, 4, 0, 5], [0, 5, 1, 6], [1, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  '-': [[0, 3, 4, 3]],
  '_': [[0, 0, 4, 0]],
  '+': [[2, 1, 2, 5], [0, 3, 4, 3]],
  '.': [[2, 0, 2, 1]]
};

/** Converts an ASCII silkscreen string into Cartesian fab-space stroke segments (Y-up). */
export function buildVectorTextSegmentsFab(
  text: string,
  originFabXUm: IntUm,
  originFabYUm: IntUm,
  heightUm: IntUm = 1000
): Array<{ x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm }> {
  const clean = text.toUpperCase().slice(0, 24);
  const scale = heightUm / 6;
  const pitch = Math.round(5.4 * scale);
  const totalW = clean.length > 0 ? (clean.length - 1) * pitch + Math.round(4 * scale) : 0;
  let cursorX = Math.round(originFabXUm - totalW / 2);
  const baseY = Math.round(originFabYUm);

  const out: Array<{ x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm }> = [];
  for (const ch of clean) {
    const strokes = STROKE_GLYPHS[ch];
    if (strokes) {
      for (const [x1, y1, x2, y2] of strokes) {
        out.push({
          x1Um: Math.round(cursorX + x1 * scale),
          y1Um: Math.round(baseY + y1 * scale),
          x2Um: Math.round(cursorX + x2 * scale),
          y2Um: Math.round(baseY + y2 * scale)
        });
      }
    }
    cursorX += pitch;
  }
  return out;
}
