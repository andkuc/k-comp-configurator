// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Section A–A as SVG: the Side View in Grey Stands Still, the Cut Moves Through It in Colour, With Names and the Smallest Gap
import type { AirGap, SectionFace, ShieldSolid, Silhouette } from '../../../../core/shield';
import { html, type Html } from '../../../../core/html';
import { GRIP_PX, RULER_PX, type CutLayout } from './layout';
import type { CutModel, CutPart } from './model';
import { gapLength, gapTone, markModel } from './names';
import { outlinePath, rectPath, surfaceOf, textWidth } from './shapes';

/** Copper is thinner than a pixel; it is drawn at least this thick, away from its board. */
const MIN_COPPER_PX = 1.6;
const NAME_HEIGHT_PX = 17;

type Box = readonly [x0: number, y0: number, x1: number, y1: number];
type Shape = Pick<SectionFace<ShieldSolid>, 's0Um' | 's1Um' | 'z0Um' | 'z1Um'>;

const boxOf = (f: Shape, l: CutLayout): Box => [l.sToPx(f.s0Um), l.zToPx(f.z1Um), l.sToPx(f.s1Um), l.zToPx(f.z0Um)];
const isInside = (f: Shape, s: number, z: number): boolean => s > f.s0Um && s < f.s1Um && z > f.z0Um && z < f.z1Um;
const mainAlong = (p: CutPart, l: CutLayout): readonly [number, number] => (l.axis === 'x' ? [p.main!.minX, p.main!.maxX] : [p.main!.minY, p.main!.maxY]);

/** The silhouette that is seen at a place, as nothing nearer covers it. */
export function silhouetteAt(side: ReadonlyArray<Silhouette<ShieldSolid>>, s: number, z: number): Silhouette<ShieldSolid> | null {
  for (let i = side.length - 1; i >= 0; i--) if (isInside(side[i], s, z)) return side[i];
  return null;
}

/** Pictures without what a single nearer one covers completely. */
function visible(side: ReadonlyArray<Silhouette<ShieldSolid>>): Silhouette<ShieldSolid>[] {
  return side.filter((g, i) => !side.some((q, j) => j > i && q.form === 'rect' && q.s0Um <= g.s0Um && q.s1Um >= g.s1Um && q.z0Um <= g.z0Um && q.z1Um >= g.z1Um));
}

/** The whole stack from the side. It depends on the direction and the size, not on the position of the line. */
export function sideViewSvg(model: CutModel, l: CutLayout): Html {
  const shapes = visible(model.sides[l.axis]).map((g) => {
    const cls = g.solid.board === 'shield' ? 'cut-side-shield' : 'cut-side-base';
    const [x0, y0, x1, y1] = boxOf(g, l);
    if (g.form === 'circle') return html`<circle class="${cls}" cx="${((x0 + x1) / 2).toFixed(1)}" cy="${((y0 + y1) / 2).toFixed(1)}" r="${((x1 - x0) / 2).toFixed(1)}"/>`;
    const d = g.outline ? outlinePath(g.outline, ([s, z]) => [l.sToPx(s), l.zToPx(z)]) : rectPath(x0, y0, x1, y1);
    return html`<path class="${cls}" d="${d}"/>`;
  });
  return html`${shapes}`;
}

/** Places for the names of the grey parts of the Shield: on their own visible surface, or in the free space above it. */
export function sideNamePlaces(model: CutModel, l: CutLayout): Map<string, readonly [number, number]> {
  const side = model.sides[l.axis];
  const out = new Map<string, readonly [number, number]>();
  for (const p of model.parts) {
    if (p.board !== 'shield' || !p.main) continue;
    const half = textWidth(p.name) / 2 + 3;
    const seen = (x: number, y: number, whose: CutPart | undefined): boolean =>
      [-half, 0, half].every((dx) => [-12, 3].every((dy) => {
        const g = silhouetteAt(side, l.pxToS(x + dx), l.pxToZ(y + dy));
        return whose ? !!g && model.partOf(g.solid) === whose : !g;
      }));
    let best: { at: readonly [number, number]; away: number } | null = null;
    for (const g of side) {
      if (model.partOf(g.solid) !== p || (g.solid.kind !== 'body' && g.solid.kind !== 'module-board')) continue;
      const [x0, y0, x1, y1] = boxOf(g, l);
      if (x1 - x0 < 2 * half || y1 - y0 < NAME_HEIGHT_PX) continue;
      const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2 + 5];
      for (let x = x0 + half; x <= x1 - half; x += 4) {
        for (let y = y0 + 14; y <= y1 - 4; y += 4) {
          const away = Math.hypot(x - cx, y - cy);
          if ((!best || away < best.away) && seen(x, y, p)) best = { at: [x, y], away };
        }
      }
    }
    if (best) {
      out.set(p.id, best.at);
      continue;
    }
    const [s0, s1] = mainAlong(p, l);
    const [cx, y] = [l.sToPx((s0 + s1) / 2), l.zToPx(p.main.topUm) - 6];
    const free = [0, 6, -6, 12, -12, 20, -20].find((dx) => seen(cx + dx, y, undefined));
    if (free !== undefined) out.set(p.id, [cx + free, y]);
  }
  return out;
}

/** Everything the line cuts, in the order of the solids: what sits inside another one comes after it. */
function cutSvg(faces: ReadonlyArray<SectionFace<ShieldSolid>>, l: CutLayout, startUm: number): Html[] {
  const runs: Array<{ key: string; cls: string; style: Html | null; hatch: string; d: string }> = [];
  for (const f of faces) {
    const { cls, style, hatch } = surfaceOf(f.solid);
    let [x0, y0, x1, y1] = boxOf({ ...f, s0Um: f.s0Um + startUm, s1Um: f.s1Um + startUm }, l);
    if (f.solid.kind === 'copper' && y1 - y0 < MIN_COPPER_PX) {
      if (f.solid.layer === 'F.Cu') y0 = y1 - MIN_COPPER_PX;
      else y1 = y0 + MIN_COPPER_PX;
    }
    const d = f.outline ? outlinePath(f.outline, ([s, z]) => [l.sToPx(s + startUm), l.zToPx(z)]) : rectPath(x0, y0, x1, y1);
    const key = `${cls}|${style ?? ''}|${hatch}`;
    const last = runs[runs.length - 1];
    if (last?.key === key) last.d += d;
    else runs.push({ key, cls, style, hatch, d });
  }
  return runs.map((r) => html`<path class="cut-face ${r.cls}" ${r.style} d="${r.d}"/>${r.hatch && html`<path class="cut-hatch-${r.hatch}" d="${r.d}"/>`}`);
}

function rulerSvg(model: CutModel, l: CutLayout): Html {
  const [z0, z1] = model.zRangeUm.map((z) => z / 1000);
  const numbers: Html[] = [];
  let ticks = '';
  for (let mm = Math.ceil(z0); mm < z1; mm++) {
    const y = l.zToPx(mm * 1000).toFixed(1);
    ticks += `M${RULER_PX - 6} ${y}h${mm % 5 === 0 ? 6 : 3}`;
    if (mm % 5 === 0 && +y > 12 && +y < l.sectionPx - 4) numbers.push(html`<text class="cut-tick" x="${RULER_PX - 9}" y="${+y + 4}">${mm}</text>`);
  }
  return html`<rect class="cut-ruler" width="${RULER_PX}" height="${l.sectionPx.toFixed(1)}"/>${numbers}<path class="cut-ticks" d="${ticks}"/>`;
}

function gapSvg(gap: AirGap, l: CutLayout, startUm: number, taken: Box[]): Html {
  const x = l.sToPx(gap.sUm + startUm);
  const [a, b] = [l.zToPx(gap.zLowerUm), l.zToPx(gap.zUpperUm)];
  const [top, bottom] = [Math.min(a, b), Math.max(a, b)];
  const tone = gapTone(gap.gapUm);
  const at = x.toFixed(1);
  const mark = tone === 'ok'
    ? html`<path class="cut-gap-line" d="M${at} ${a.toFixed(1)}V${b.toFixed(1)}M${(x - 6).toFixed(1)} ${a.toFixed(1)}h12M${(x - 6).toFixed(1)} ${b.toFixed(1)}h12"/>`
    : html`<rect class="cut-gap-core" x="${(x - 7).toFixed(1)}" y="${(top - 1).toFixed(1)}" width="14" height="${(bottom - top + 2).toFixed(1)}"/><circle class="cut-gap-line" cx="${at}" cy="${((a + b) / 2).toFixed(1)}" r="${clampRadius(bottom - top)}"/>`;
  const text = markModel(gapLength(gap.gapUm), gap.upper, gap.lower);
  const width = textWidth(text) + 18;
  const y = tone === 'ok' ? (a + b) / 2 : Math.min(bottom + 28, l.sectionPx - 14);
  // Beside the marker, on the side where there is room before the grip
  const right = x + 22 + width < l.widthPx - GRIP_PX;
  const left = right ? x + 22 : Math.max(RULER_PX + 2, x - 22 - width);
  taken.push([left - 2, y - 14, left + width + 2, y + 14], [x - 18, top - 18, x + 18, bottom + 18]);
  const pill = html`<rect class="cut-pill" x="${left.toFixed(1)}" y="${(y - 12).toFixed(1)}" width="${width.toFixed(1)}" height="24" rx="6"/><text class="cut-pill-text" x="${(left + width / 2).toFixed(1)}" y="${(y + 4.5).toFixed(1)}">${text}</text>`;
  return html`<g class="is-${tone}"><path class="cut-lead-line" d="M${at} ${bottom.toFixed(1)}V${l.sectionPx.toFixed(1)}"/>${mark}${pill}</g>`;
}

/** Cut parts in strong letters, grey ones of the Shield in pale letters, as far as there is room. */
function namesSvg(model: CutModel, l: CutLayout, faces: ReadonlyArray<SectionFace<ShieldSolid>>, startUm: number, pale: ReadonlyMap<string, readonly [number, number]>, taken: Box[]): Html[] {
  const [minX, maxX] = [RULER_PX + 2, l.widthPx - GRIP_PX];
  const room = (x: number, y: number, width: number): boolean => {
    const r: Box = [x - width / 2 - 3, y - 13, x + width / 2 + 3, y + 5];
    if (r[0] < minX || r[2] > maxX || r[1] < 0 || taken.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) return false;
    taken.push(r);
    return true;
  };
  const names: Html[] = [];
  const write = (cls: string, x: number, y: number, name: string): number => names.push(html`<text class="${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${name}</text>`);
  const done = new Set<string>();
  const cut = new Set<string>();
  for (const f of faces) {
    const p = model.partOf(f.solid);
    if (!p) continue;
    cut.add(p.id);
    if (done.has(p.id) || (f.solid.kind !== 'body' && f.solid.kind !== 'module-board')) continue;
    const width = textWidth(p.name);
    const [x0, x1] = [Math.max(l.sToPx(f.s0Um + startUm), minX), Math.min(l.sToPx(f.s1Um + startUm), maxX)];
    const [y0, y1] = [l.zToPx(f.z1Um), l.zToPx(f.z0Um)];
    if (x1 - x0 < width + 8 || y1 - y0 < NAME_HEIGHT_PX) continue;
    const x = (x0 + x1) / 2;
    const y = [(y0 + y1) / 2 + 4.5, y1 - 7, y0 + 15].find((v) => room(x, v, width));
    if (y === undefined) continue;
    done.add(p.id);
    write('cut-name is-on', x, y, p.name);
  }
  // Those that are cut first: they matter more than a grey neighbour
  const rest = model.parts.filter((p) => p.board === 'shield' && p.main && !done.has(p.id)).sort((a, b) => +cut.has(b.id) - +cut.has(a.id));
  for (const p of rest) {
    const [s0, s1] = mainAlong(p, l);
    const place = cut.has(p.id) ? ([l.sToPx((s0 + s1) / 2), l.zToPx(p.main!.topUm) - 6] as const) : pale.get(p.id);
    if (place && room(place[0], place[1], textWidth(p.name))) write(cut.has(p.id) ? 'cut-name' : 'cut-name is-pale', place[0], place[1], p.name);
  }
  const board = model.parts.find((p) => p.kind === 'board' && p.board === 'shield');
  if (board) {
    const x = l.sToPx(l.axis === 'x' ? board.bounds.minX : board.bounds.minY) - 6 - textWidth('Shield') / 2;
    const y = l.zToPx((board.z0Um + board.z1Um) / 2) + 4.5;
    if (room(x, y, textWidth('Shield'))) write(cut.has(board.id) ? 'cut-name' : 'cut-name is-pale', x, y, 'Shield');
  }
  return names;
}

export interface SectionPicture {
  readonly model: CutModel;
  readonly layout: CutLayout;
  readonly faces: ReadonlyArray<SectionFace<ShieldSolid>>;
  /** Place along the line where the cut begins; the faces count from there. */
  readonly startUm: number;
  readonly gap: AirGap | null;
  readonly paleNames: ReadonlyMap<string, readonly [number, number]>;
  /** Height of the plan, if there is a grip for it. */
  readonly zUm: number | null;
}

/** The circle marks the place; around a deep overlap it would fill the picture (px). */
const clampRadius = (gapPx: number): string => Math.max(17, Math.min(32, gapPx)).toFixed(1);

/** Line B–B: the height at which the plan is cut. */
function heightLineSvg(zUm: number, l: CutLayout): Html {
  const y = Math.max(1, Math.min(l.sectionPx - 1, l.zToPx(zUm))).toFixed(1);
  return html`<path class="cut-line-b" d="M${RULER_PX} ${y}H${l.widthPx.toFixed(1)}"/>`;
}

export function sectionSvg(p: SectionPicture): Html {
  const { model, layout: l, faces, startUm } = p;
  // The mark of the gap takes its place first, the names keep clear of it
  const taken: Box[] = [];
  const mark = p.gap && gapSvg(p.gap, l, startUm, taken);
  const names = namesSvg(model, l, faces, startUm, p.paleNames, taken);
  return html`${cutSvg(faces, l, startUm)}${names}${rulerSvg(model, l)}${mark}${p.zUm !== null && heightLineSvg(p.zUm, l)}`;
}
