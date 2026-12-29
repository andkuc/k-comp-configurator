// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What Lies Under the Pointer in Either View, Where the Cut Goes for a Part, and the Frame That Both Views Show Around It
import { placeOnCut, solidSeenAt, type SectionFace, type ShieldSolid } from '../../../../core/shield';
import { html, type Html } from '../../../../core/html';
import { silhouetteAt } from './draw-section';
import { RULER_PX, type CutLayout } from './layout';
import type { CutModel, CutPart } from './model';
import { textWidth } from './shapes';

/** Thin things can be hit this far beside them (px). */
const TOLERANCE_PX = 2;
/** A cut through a row of pins shows more than one through the middle of the part, if the row is this close to it. */
const PIN_ROW_UM = 2_000;

export interface Look {
  readonly view: 'section' | 'plan';
  readonly sUm: number;
  readonly solid: ShieldSolid | null;
  readonly part: CutPart | undefined;
  /** Grey in the section: a click moves the line into it. */
  readonly canJump: boolean;
  readonly at: readonly [xPx: number, yPx: number];
}

export function lookSection(model: CutModel, l: CutLayout, faces: ReadonlyArray<SectionFace<ShieldSolid>>, startUm: number, at: readonly [number, number]): Look {
  const [sUm, z] = [l.pxToS(at[0]), l.pxToZ(at[1])];
  const tol = TOLERANCE_PX / l.k;
  const cut = faces.filter((f) => sUm > f.s0Um + startUm - tol && sUm < f.s1Um + startUm + tol && z > f.z0Um - tol && z < f.z1Um + tol).pop();
  const solid = cut?.solid ?? silhouetteAt(model.sides[l.axis], sUm, z)?.solid ?? null;
  const part = solid ? model.partOf(solid) : undefined;
  return { view: 'section', sUm, solid, part, canJump: !cut && !!part, at };
}

export function lookPlan(model: CutModel, l: CutLayout, zUm: number, at: readonly [number, number]): Look {
  const { xUm, yUm } = l.pxToPlan(at[0], at[1]);
  const solid = solidSeenAt(model.scene.solids, xUm, yUm, zUm);
  return { view: 'plan', sUm: l.pxToS(at[0]), solid, part: solid ? model.partOf(solid) : undefined, canJump: false, at };
}

/** Position of the line that cuts a part: its row of pins, or its middle. */
export function positionInPart(model: CutModel, l: CutLayout, part: CutPart): number {
  const { minX, minY, maxX, maxY } = part.main ?? part.bounds;
  const [from, to] = l.axis === 'x' ? [minY, maxY] : [minX, maxX];
  const [lo, hi] = model.range[l.axis];
  const inside = (v: number): number => Math.max(lo, Math.min(hi, v));
  const middle = inside((from + to) / 2);
  const rows = model.pads.filter((p) => p.partId === part.id && p.kind === 'tht').map((p) => placeOnCut(p, l.axis).atUm);
  const row = rows.reduce((best, v) => (Math.abs(v - middle) < Math.abs(best - middle) ? v : best), Infinity);
  return Math.abs(row - middle) < PIN_ROW_UM ? row : middle;
}

function frameSvg(part: CutPart, l: CutLayout, view: Look['view']): Html {
  const { minX, minY, maxX, maxY } = part.bounds;
  const [s0, s1] = l.axis === 'x' ? [minX, maxX] : [minY, maxY];
  const [a, b] = view === 'section' ? [[l.sToPx(s0), l.zToPx(part.z1Um)], [l.sToPx(s1), l.zToPx(part.z0Um)]] : [l.planToPx(minX, minY), l.planToPx(maxX, maxY)];
  const [x, y] = [Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2];
  return html`<rect class="cut-frame-mark" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(Math.abs(a[0] - b[0]) + 4).toFixed(1)}" height="${(Math.abs(a[1] - b[1]) + 4).toFixed(1)}" rx="4"/>`;
}

/** The same place and the same frame in both views; the words stand where the pointer is. */
export function lookSvg(look: Look, l: CutLayout, view: Look['view'], lines: ReadonlyArray<string>): Html {
  const heightPx = view === 'section' ? l.sectionPx : l.planPx;
  const x = l.sToPx(look.sUm).toFixed(1);
  const place = html`<path class="cut-look-line" d="M${x} 0V${heightPx.toFixed(1)}"/>${look.part && look.part.kind !== 'board' && frameSvg(look.part, l, view)}`;
  if (view !== look.view || lines.length === 0) return place;
  const width = Math.max(...lines.map(textWidth)) + 18;
  const height = lines.length * 18 + 8;
  const left = Math.max(RULER_PX + 2, Math.min(l.widthPx - width - 4, look.at[0] + 14));
  const top = look.at[1] - height - 12 > 0 ? look.at[1] - height - 12 : Math.min(heightPx - height - 2, look.at[1] + 16);
  const words = lines.map((line, i) => html`<text class="cut-tip-text ${i > 0 ? 'is-hint' : ''}" x="${(left + 9).toFixed(1)}" y="${(top + 17 + i * 18).toFixed(1)}">${line}</text>`);
  return html`${place}<rect class="cut-tip" x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${width.toFixed(1)}" height="${height}" rx="6"/>${words}`;
}
