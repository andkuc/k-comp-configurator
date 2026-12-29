// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Plan or Section B–B as SVG: Seen From Above in Pale Colours, Cut at the Chosen Height, With the Line A–A, Tight Spots & Air Gap Map
import { TOUCH_UM, gapAtCellUm, computePlan, type AirGap, type AirGapMap, type PlanFace, type ShieldSolid } from '../../../../core/shield';
import { html, type Html } from '../../../../core/html';
import { GRIP_PX, type CutLayout } from './layout';
import { CLOSE_LIMIT_UM, TIGHT_LIMIT_UM, type CutModel, type RibbonMark } from './model';
import { gapTone } from './names';
import { holesPath, planPath, surfaceOf, textWidth } from './shapes';

/** Bodies lower than this do not need an outline when the cut runs below them. */
const LOW_BODY_UM = 1_500;
const RIBBON_PX = 8;

interface Run {
  readonly key: string;
  readonly attrs: Html;
  readonly fillRule: Html | null;
  readonly hatch: string;
  d: string;
}

/** All drills of the Shield as holes in one large sheet: copper can be narrower than the hole it ends at. */
export function drillClipPath(model: CutModel): string {
  const board = model.scene.solids.find((o) => o.kind === 'board' && o.board === 'shield');
  return `M-1e6 -1e6H1e6V1e6H-1e6Z${holesPath(board?.holes ?? [])}`;
}

/** The drills go through these, see `drillClipPath`; other solids have their own holes. */
const isDrilled = (o: ShieldSolid): boolean => o.kind === 'copper' || (o.kind === 'board' && o.board === 'shield');

function styleOf(f: PlanFace<ShieldSolid>): Omit<Run, 'd'> {
  const o = f.solid;
  const isCut = f.state === 'cut';
  const { cls, style, hatch } = surfaceOf(o);
  const isPlate = f.outline.shape === 'plate';
  const drilled = isDrilled(o);
  const holes = !drilled && !!o.holes?.length;
  const classes = ['cut-plan-face', cls, isCut ? '' : 'is-pale', !isCut && o.board === 'base' ? 'is-base' : ''].filter(Boolean).join(' ');
  const fillRule = isPlate || holes ? html`fill-rule="evenodd"` : null;
  const attrs = html`class="${classes}" ${style} ${fillRule} ${drilled && html`clip-path="url(#cut-drills)"`}`;
  // Rings that may overlap must not share one even-odd path
  const alone = isPlate || (holes && o.kind !== 'plating') ? o.ownerId : '';
  return { key: `${attrs}|${isCut ? hatch : ''}|${alone}`, attrs, fillRule, hatch: isCut ? hatch : '' };
}

/** The stack from above, in µm. Drawn anew only when the height or the design changes. */
export function planSvg(model: CutModel, zUm: number): Html {
  const runs: Run[] = [];
  let above = '';
  for (const f of computePlan(model.scene.solids, zUm)) {
    const o = f.solid;
    if (f.state === 'above') {
      if (o.kind === 'board' || o.kind === 'module-board' || (o.kind === 'body' && o.z1Um - o.z0Um > LOW_BODY_UM)) above += planPath(f.outline);
      continue;
    }
    const next = styleOf(f);
    const d = planPath(f.outline) + (isDrilled(o) || !o.holes ? '' : holesPath(o.holes));
    const last = runs[runs.length - 1];
    if (last?.key === next.key) last.d += d;
    else runs.push({ ...next, d });
  }
  const faces = runs.map((r) => html`<path ${r.attrs} d="${r.d}"/>${r.hatch && html`<path class="cut-plan-hatch-${r.hatch}" ${r.fillRule} d="${r.d}"/>`}`);
  return html`${faces}${above && html`<path class="cut-above" d="${above}"/>`}`;
}

const MAP_CLASSES = [
  { cls: 'is-err', below: -TOUCH_UM },
  { cls: 'is-warn', below: CLOSE_LIMIT_UM },
  { cls: 'is-near', below: TIGHT_LIMIT_UM }
] as const;

/** The air gap everywhere, one square per cell, in three classes; an overlap is hatched as well. */
export function gapMapSvg(map: AirGapMap): Html {
  const paths = ['', '', ''];
  const classOf = (column: number, row: number): number => MAP_CLASSES.findIndex((c) => gapAtCellUm(map, column, row) < c.below);
  for (let row = 0; row < map.rows; row++) {
    for (let column = 0; column < map.columns; ) {
      const cls = classOf(column, row);
      const from = column;
      while (column < map.columns && classOf(column, row) === cls) column++;
      if (cls >= 0) paths[cls] += `M${map.originUm.xUm + from * map.cellUm} ${map.originUm.yUm + row * map.cellUm}h${(column - from) * map.cellUm}v${map.cellUm}h${-(column - from) * map.cellUm}Z`;
    }
  }
  const classes = paths.map((d, i) => d && html`<path class="cut-map ${MAP_CLASSES[i].cls}" d="${d}"/>`);
  return html`${classes}${paths[0] && html`<path class="cut-map-hatch" d="${paths[0]}"/>`}`;
}

export interface PlanOverlay {
  readonly model: CutModel;
  readonly layout: CutLayout;
  readonly ribbon: ReadonlyArray<RibbonMark>;
  readonly atUm: number;
  readonly startUm: number;
  readonly gap: AirGap | null;
}

/** What lies over the plan and stays upright on the turned sheet: names, line, direction of view and the smallest gap. */
export function planOverlaySvg({ model, layout: l, ribbon, atUm, startUm, gap }: PlanOverlay): Html {
  const h: Html[] = [];
  for (const p of model.parts) {
    if (p.board !== 'shield' || !p.main) continue;
    const [x, y] = l.planToPx((p.main.minX + p.main.maxX) / 2, (p.main.minY + p.main.maxY) / 2);
    const half = textWidth(p.name) / 2 + 2;
    if (x > half && x < l.widthPx - half) h.push(html`<text class="cut-name" x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}">${p.name}</text>`);
  }
  for (const r of ribbon) {
    const [a, b] = [l.atToPx(r.fromUm), l.atToPx(r.toUm)];
    h.push(html`<rect class="cut-ribbon is-${r.gapUm < CLOSE_LIMIT_UM ? gapTone(r.gapUm) : 'near'}" x="${(l.widthPx - RIBBON_PX).toFixed(1)}" y="${Math.min(a, b).toFixed(1)}" width="${RIBBON_PX}" height="${(Math.abs(a - b) + 0.5).toFixed(1)}"/>`);
  }
  const v = l.atToPx(atUm).toFixed(1);
  if (gap) {
    const x = l.sToPx(gap.sUm + startUm).toFixed(1);
    h.push(html`<g class="is-${gapTone(gap.gapUm)}"><path class="cut-lead-line" d="M${x} 0V${v}"/><circle class="cut-gap-line" cx="${x}" cy="${v}" r="9"/></g>`);
  }
  // The arrow shows the direction of view, as in a technical drawing: away from the reader of the plan
  h.push(html`<path class="cut-line-a" d="M0 ${v}H${(l.widthPx - GRIP_PX / 2).toFixed(1)}"/><path class="cut-arrow" d="M4 ${v}h20M14 ${v}v-18m-5 7l5 -8l5 8"/><text class="cut-letter" x="28" y="${(+v - 6).toFixed(1)}">A</text>`);
  return html`${h}`;
}
