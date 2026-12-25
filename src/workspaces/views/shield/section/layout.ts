// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Section Above Plan With One Scale and One Horizontal Axis, so That a Pin Stands Above Its Pad (Pure Arithmetic)
import type { CutAxis, Interval } from '../../../../core/shield';
import type { PointUm } from '../../../../types';
import type { CutModel } from './model';

/** Space for the ruler at the left and the grips at the right (px); the Shield stays clear of both. */
export const RULER_PX = 30;
export const GRIP_PX = 34;
/** Lower than this the pictures scroll instead of getting smaller (px). */
const MIN_HEIGHT_PX = 340;
/** 14 px for a millimetre; small Shields would only get coarse beyond that. */
const MAX_SCALE = 0.014;
const EDGE_UM = 1_500;

export interface CutLayout {
  readonly axis: CutAxis;
  /** px per µm. */
  readonly k: number;
  readonly widthPx: number;
  readonly sectionPx: number;
  readonly planPx: number;
  /** Place along the line at the left edge. */
  readonly s0Um: number;
  sToPx(sUm: number): number;
  pxToS(xPx: number): number;
  zToPx(zUm: number): number;
  pxToZ(yPx: number): number;
  /** Position of the line in the plan: y grows downwards, x grows upwards on the turned sheet. */
  atToPx(atUm: number): number;
  pxToAt(yPx: number): number;
  planToPx(xUm: number, yUm: number): readonly [number, number];
  pxToPlan(xPx: number, yPx: number): PointUm;
}

export function computeCutLayout(model: Pick<CutModel, 'zRangeUm' | 'range' | 'along'>, axis: CutAxis, widthPx: number, heightPx: number): CutLayout {
  const [z0, z1] = model.zRangeUm;
  const [d0, d1] = model.range[axis];
  const { shield, all } = model.along[axis];
  const length = (i: Interval): number => i[1] - i[0];
  const room = Math.max(MIN_HEIGHT_PX, heightPx);
  const k = Math.min((widthPx - RULER_PX - GRIP_PX) / (length(shield) + EDGE_UM), room / (z1 - z0 + d1 - d0), MAX_SCALE);

  // The Shield in the middle, moved so far that no width is wasted beside the base board
  const [left, right] = [all[0] - (RULER_PX + 4) / k, all[1] + GRIP_PX / k];
  const seen = widthPx / k;
  const centred = (shield[0] + shield[1]) / 2 - (widthPx / 2 + (RULER_PX - GRIP_PX) / 2) / k;
  const s0Um = seen >= right - left ? (left + right - seen) / 2 : Math.max(left, Math.min(right - seen, centred));

  const across = axis === 'x';
  const atToPx = (atUm: number): number => (across ? atUm - d0 : d1 - atUm) * k;
  const pxToAt = (yPx: number): number => (across ? d0 + yPx / k : d1 - yPx / k);
  const sToPx = (sUm: number): number => (sUm - s0Um) * k;
  const pxToS = (xPx: number): number => s0Um + xPx / k;
  return {
    axis,
    k,
    widthPx,
    sectionPx: (z1 - z0) * k,
    planPx: (d1 - d0) * k,
    s0Um,
    sToPx,
    pxToS,
    zToPx: (zUm) => (z1 - zUm) * k,
    pxToZ: (yPx) => z1 - yPx / k,
    atToPx,
    pxToAt,
    planToPx: (xUm, yUm) => (across ? [sToPx(xUm), atToPx(yUm)] : [sToPx(yUm), atToPx(xUm)]),
    pxToPlan: (xPx, yPx) => (across ? { xUm: pxToS(xPx), yUm: pxToAt(yPx) } : { xUm: pxToAt(yPx), yUm: pxToS(xPx) })
  };
}

/** Matrix of the plan's drawing (µm) while the sheet turns: 0 across, 1 lengthwise. `from` is the layout it comes from. */
export function planMatrix(layout: CutLayout, turn: { readonly from: CutLayout; readonly part: number } | null): string {
  const place = (l: CutLayout): { angle: number; k: number; e: number; f: number; c: PointUm } => {
    const c = l.pxToPlan(l.widthPx / 2, l.planPx / 2);
    return { angle: l.axis === 'x' ? 0 : -90, k: l.k, e: l.widthPx / 2, f: l.planPx / 2, c };
  };
  const to = place(layout);
  const now = turn && turn.part < 1 ? place(turn.from) : to;
  const mix = (a: number, b: number): number => (turn ? a + (b - a) * turn.part : b);
  const [k, angle] = [mix(now.k, to.k), (mix(now.angle, to.angle) * Math.PI) / 180];
  const [cx, cy] = [mix(now.c.xUm, to.c.xUm), mix(now.c.yUm, to.c.yUm)];
  const [a, b] = [k * Math.cos(angle), k * Math.sin(angle)];
  const [e, f] = [mix(now.e, to.e) - a * cx + b * cy, mix(now.f, to.f) - b * cx - a * cy];
  return `matrix(${[a, b, -b, a, e, f].map((v) => +v.toFixed(7)).join(' ')})`;
}
