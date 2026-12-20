// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Cartesian Manufacturing Coordinate Frame (Bottom-Left First-Quadrant Origin)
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
