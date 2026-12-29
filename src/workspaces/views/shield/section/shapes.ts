// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// SVG Paths & Surfaces of the Section View: Cut Is Coloured and Hatched, Everything Else Is Pale (Colours: 14-section.css)
import type { PlanOutline, RoundHoleUm, SectionPoint, ShieldSolid } from '../../../../core/shield';
import { html, type Html } from '../../../../core/html';
import type { PointUm } from '../../../../types';

const px = (v: number): string => v.toFixed(1);
const um = (v: number): number => Math.round(v);

/** Section, in px. */
export const rectPath = (x0: number, y0: number, x1: number, y1: number): string => `M${px(x0)} ${px(y0)}H${px(x1)}V${px(y1)}H${px(x0)}Z`;
export const outlinePath = (points: ReadonlyArray<SectionPoint>, toPx: (p: SectionPoint) => readonly [number, number]): string =>
  `M${points.map((p) => toPx(p).map(px).join(' ')).join('L')}Z`;

/** Plan, in µm. */
export const discPath = (x: number, y: number, r: number): string => `M${um(x - r)} ${um(y)}a${um(r)} ${um(r)} 0 1 0 ${2 * um(r)} 0a${um(r)} ${um(r)} 0 1 0 ${-2 * um(r)} 0Z`;
export const holesPath = (holes: ReadonlyArray<RoundHoleUm>): string => holes.map((h) => discPath(h.xUm, h.yUm, h.radiusUm)).join('');
const ringPath = (ring: ReadonlyArray<PointUm>): string => `M${ring.map((p) => `${um(p.xUm)} ${um(p.yUm)}`).join('L')}Z`;

export function planPath(o: PlanOutline): string {
  if (o.shape === 'box') return `M${um(o.minX)} ${um(o.minY)}H${um(o.maxX)}V${um(o.maxY)}H${um(o.minX)}Z`;
  if (o.shape === 'post') return discPath(o.xUm, o.yUm, o.radiusUm);
  if (o.shape === 'plate') return o.rings.map(ringPath).join('');
  const { from, to, radiusUm: r } = o;
  const length = Math.hypot(to.xUm - from.xUm, to.yUm - from.yUm);
  if (length < 1) return discPath(from.xUm, from.yUm, r);
  const [a, b] = [(-(to.yUm - from.yUm) / length) * r, ((to.xUm - from.xUm) / length) * r];
  const arc = (x: number, y: number): string => `A${um(r)} ${um(r)} 0 0 1 ${um(x)} ${um(y)}`;
  return `M${um(from.xUm + a)} ${um(from.yUm + b)}${arc(from.xUm - a, from.yUm - b)}L${um(to.xUm - a)} ${um(to.yUm - b)}${arc(to.xUm + a, to.yUm + b)}Z`;
}

export interface Surface {
  /** Names the colour in the stylesheet. */
  readonly cls: string;
  /** Attribute with the own colour of a body, as a variable for the stylesheet. */
  readonly style: Html | null;
  /** Id of the hatch pattern; copper and solder are too small for one. */
  readonly hatch: '' | '1' | '2' | '3' | '4';
}

const HEX = /^#[0-9a-f]{3,8}$/i;

const FILLS: Readonly<Record<ShieldSolid['kind'], string>> = {
  board: 'cut-c-board',
  'module-board': 'cut-c-body',
  body: 'cut-c-body',
  copper: 'cut-c-top',
  plating: 'cut-c-wall',
  fill: 'cut-c-solder',
  housing: 'cut-c-plastic',
  contact: 'cut-c-gold',
  lead: 'cut-c-lead',
  joint: 'cut-c-solder'
};

/** Neighbours get different hatching, as in a technical drawing. */
export function surfaceOf(o: ShieldSolid): Surface {
  const cls = o.kind === 'copper' && o.layer === 'B.Cu' ? 'cut-c-bottom' : FILLS[o.kind];
  const onBase = o.board === 'base';
  if (o.kind === 'board') return { cls, style: null, hatch: onBase ? '2' : '1' };
  if (o.kind === 'housing') return { cls, style: null, hatch: onBase ? '3' : '4' };
  if (o.kind !== 'body' && o.kind !== 'module-board') return { cls, style: null, hatch: '' };
  const colour = o.colorHex && HEX.test(o.colorHex) ? html`style="--cut-own:${o.colorHex}"` : null;
  return { cls, style: colour, hatch: o.id % 2 === 0 ? '3' : '4' };
}

let ink: CanvasRenderingContext2D | null | undefined;

/** Width of a name in the picture (px); a good guess where nothing can be measured. */
export function textWidth(text: string): number {
  if (ink === undefined) {
    ink = document.createElement('canvas').getContext('2d');
    if (ink) ink.font = '600 12.5px system-ui, -apple-system, "Segoe UI", sans-serif';
  }
  return ink?.measureText(text)?.width ?? text.length * 7.2;
}
