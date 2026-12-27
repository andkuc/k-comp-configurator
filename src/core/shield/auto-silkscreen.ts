// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Automatic Silkscreen Labels (#75): RefDes, Compact Values & Pinout, Collision-Free and Inside the Board (+ Omissions, #79)
import type {
  BoardProfile,
  IntUm,
  PointUm,
  ShieldBoardOutline,
  ShieldDocument,
  ShieldGraphicItem
} from '../../types';
import {
  compactSilkValueLabel,
  resolveSilkscreenOptions,
  sanitizeSilkText,
  shortenBoardPinLabel,
  shortenConnectorPinLabel
} from './auto-silkscreen-text';
import { footprintSilkBodyLocalUm } from './auto-silkscreen-body';
import { connectorPinCandidates, normalRotationDeg, pinOrigin, rowGeometry, type Vec } from './auto-silkscreen-pins';
import { resolveEffectiveOutline } from './edge-cuts';
import { getFootprintDef } from './footprints';
import { parseHolderFootprintId } from './holder-footprint';
import { getOutlineBoundsUm, getPartCourtyardBoundsUm, type RectBoundsUm } from './model';
import { pointInBoardUm, resolveAllPads, type ResolvedPad } from './routing/geom';
import { measureVectorTextDescentUm, measureVectorTextUm } from './vector-font';

export type AutoSilkscreenLabelKind = 'refdes' | 'value' | 'pin';
export type AutoSilkscreenLayer = 'F.SilkS' | 'B.SilkS';

export interface AutoSilkscreenLabel {
  readonly id: string;
  readonly partId: string;
  readonly kind: AutoSilkscreenLabelKind;
  readonly layer: AutoSilkscreenLayer;
  readonly text: string;
  /** Text origin (horizontal center, vertical middle of the cap height), world µm. */
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly rotationDeg: number;
  readonly heightUm: IntUm;
  readonly strokeUm: IntUm;
  readonly mirror: boolean;
}

/** A label the generator found no free spot for (pads, other labels, board edge); reported by the pre-flight (#79). */
export interface AutoSilkscreenOmission {
  readonly id: string;
  readonly partId: string;
  readonly kind: AutoSilkscreenLabelKind;
  readonly text: string;
}

export interface AutoSilkscreenLayout {
  readonly labels: ReadonlyArray<AutoSilkscreenLabel>;
  readonly omitted: ReadonlyArray<AutoSilkscreenOmission>;
}

const LABEL_SIZES: Readonly<Record<AutoSilkscreenLabelKind, { readonly heightUm: IntUm; readonly strokeUm: IntUm }>> = {
  refdes: { heightUm: 950, strokeUm: 150 },
  value: { heightUm: 850, strokeUm: 150 },
  pin: { heightUm: 800, strokeUm: 140 }
};
const SILK_TO_PAD_CLEARANCE_UM = 150;
const LABEL_TO_LABEL_GAP_UM = 100;
const NAME_TO_VALUE_GAP_UM = 600;
const BOARD_EDGE_INSET_UM = 250;
const COURTYARD_GAPS_UM: ReadonlyArray<IntUm> = [150, 300, 1000, 2000];
const NO_LABEL_ROLES: ReadonlySet<string> = new Set(['mounting-hole', 'standoff', 'base-header']);

type Side = 'N' | 'S' | 'E' | 'W';
interface Shape {
  readonly text: string;
  readonly kind: AutoSilkscreenLabelKind;
  readonly rotationDeg: number;
  readonly mirror: boolean;
  /** Bounds relative to the text origin. */
  readonly box: RectBoundsUm;
}
interface Placement { readonly xUm: IntUm; readonly yUm: IntUm; readonly rect: RectBoundsUm; readonly index: number }
interface Ctx {
  readonly outline: ShieldBoardOutline;
  readonly outlineVerts: ReadonlyArray<PointUm>;
  readonly hard: Record<AutoSilkscreenLayer, RectBoundsUm[]>;
  readonly soft: Record<AutoSilkscreenLayer, Array<{ readonly partId: string; readonly rect: RectBoundsUm }>>;
  readonly out: AutoSilkscreenLabel[];
  readonly omitted: AutoSilkscreenOmission[];
}

function overlaps(a: RectBoundsUm, b: RectBoundsUm): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

function expand(r: RectBoundsUm, d: number): RectBoundsUm {
  return { minX: r.minX - d, minY: r.minY - d, maxX: r.maxX + d, maxY: r.maxY + d };
}

function offsetRect(r: RectBoundsUm, x: number, y: number): RectBoundsUm {
  return { minX: r.minX + x, minY: r.minY + y, maxX: r.maxX + x, maxY: r.maxY + y };
}

function localLabelBox(text: string, heightUm: IntUm, strokeUm: IntUm, rotationDeg: number, mirror: boolean): RectBoundsUm {
  const m = measureVectorTextUm(text, heightUm, 'center');
  const hs = Math.ceil(strokeUm / 2);
  const x0 = m.minXLocalUm - hs;
  const x1 = m.maxXLocalUm + hs;
  const y0 = -Math.round(m.heightUm / 2) - hs;
  const y1 = Math.round(m.heightUm / 2) + measureVectorTextDescentUm(text, heightUm) + hs;
  const rad = ((rotationDeg % 360) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [cx, ly] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
    const lx = mirror ? -cx : cx;
    const x = lx * cos - ly * sin;
    const y = lx * sin + ly * cos;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX: Math.floor(minX), minY: Math.floor(minY), maxX: Math.ceil(maxX), maxY: Math.ceil(maxY) };
}

function makeShape(text: string, kind: AutoSilkscreenLabelKind, rotationDeg: number, mirror: boolean): Shape {
  const size = LABEL_SIZES[kind];
  return { text, kind, rotationDeg, mirror, box: localLabelBox(text, size.heightUm, size.strokeUm, rotationDeg, mirror) };
}

/** World-space bounds of a label's strokes (half stroke and descenders included). */
export function getAutoSilkscreenLabelBoundsUm(label: AutoSilkscreenLabel): RectBoundsUm {
  const box = localLabelBox(label.text, label.heightUm, label.strokeUm, label.rotationDeg, label.mirror);
  return offsetRect(box, label.xUm, label.yUm);
}

/** The label as a regular `text` graphic, so every consumer reuses its `flattenGraphicItem` path. */
export function autoSilkscreenLabelToGraphic(label: AutoSilkscreenLabel): ShieldGraphicItem {
  return {
    id: `auto:${label.id}`,
    layer: label.layer,
    kind: 'text',
    xUm: label.xUm,
    yUm: label.yUm,
    rotationDeg: label.rotationDeg,
    text: label.text,
    heightUm: label.heightUm,
    strokeWidthUm: label.strokeUm,
    align: 'center',
    mirror: label.mirror
  };
}

function padObstacle(pad: ResolvedPad): RectBoundsUm {
  let hx: number;
  let hy: number;
  if (pad.shape === 'circle') {
    hx = hy = Math.max(pad.widthUm, pad.heightUm) / 2;
  } else {
    const rad = (pad.rotationDeg * Math.PI) / 180;
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    hx = (c * pad.widthUm + s * pad.heightUm) / 2;
    hy = (s * pad.widthUm + c * pad.heightUm) / 2;
  }
  const hd = pad.drillUm / 2;
  hx = Math.ceil(Math.max(hx, hd)) + SILK_TO_PAD_CLEARANCE_UM;
  hy = Math.ceil(Math.max(hy, hd)) + SILK_TO_PAD_CLEARANCE_UM;
  return { minX: pad.xUm - hx, minY: pad.yUm - hy, maxX: pad.xUm + hx, maxY: pad.yUm + hy };
}

function insideBoard(ctx: Ctx, rect: RectBoundsUm): boolean {
  const e = expand(rect, BOARD_EDGE_INSET_UM);
  const corners: ReadonlyArray<readonly [number, number]> = [[e.minX, e.minY], [e.maxX, e.minY], [e.maxX, e.maxY], [e.minX, e.maxY]];
  for (const [x, y] of corners) {
    if (!pointInBoardUm(x, y, ctx.outline)) return false;
  }
  return !ctx.outlineVerts.some((v) => v.xUm > e.minX && v.xUm < e.maxX && v.yUm > e.minY && v.yUm < e.maxY);
}

function fits(ctx: Ctx, layer: AutoSilkscreenLayer, rect: RectBoundsUm, useSoft: boolean, ownPartId: string | null): boolean {
  if (!insideBoard(ctx, rect)) return false;
  if (ctx.hard[layer].some((o) => overlaps(rect, o))) return false;
  if (useSoft && ctx.soft[layer].some((o) => o.partId !== ownPartId && overlaps(rect, o.rect))) return false;
  return true;
}

/** First candidate that fits with courtyards as soft obstacles; a second pass ignores them. */
function tryPlace(
  ctx: Ctx,
  layer: AutoSilkscreenLayer,
  shape: Shape,
  candidates: ReadonlyArray<Vec>,
  ownPartId: string | null
): Placement | null {
  for (const useSoft of [true, false]) {
    for (let index = 0; index < candidates.length; index++) {
      const xUm = Math.round(candidates[index].x);
      const yUm = Math.round(candidates[index].y);
      const rect = offsetRect(shape.box, xUm, yUm);
      if (fits(ctx, layer, rect, useSoft, ownPartId)) return { xUm, yUm, rect, index };
    }
  }
  return null;
}

function commit(ctx: Ctx, id: string, partId: string, layer: AutoSilkscreenLayer, shape: Shape, p: Placement): void {
  ctx.hard[layer].push(expand(p.rect, LABEL_TO_LABEL_GAP_UM));
  const size = LABEL_SIZES[shape.kind];
  ctx.out.push({
    id,
    partId,
    kind: shape.kind,
    layer,
    text: shape.text,
    xUm: p.xUm,
    yUm: p.yUm,
    rotationDeg: shape.rotationDeg,
    heightUm: size.heightUm,
    strokeUm: size.strokeUm,
    mirror: shape.mirror
  });
}

/** `tryPlace` + `commit`; a label without a fitting candidate is recorded as omitted (#79). */
function place(
  ctx: Ctx,
  id: string,
  partId: string,
  layer: AutoSilkscreenLayer,
  shape: Shape,
  candidates: ReadonlyArray<Vec>,
  ownPartId: string | null
): Placement | null {
  const p = tryPlace(ctx, layer, shape, candidates, ownPartId);
  if (p) commit(ctx, id, partId, layer, shape, p);
  else ctx.omitted.push({ id, partId, kind: shape.kind, text: shape.text });
  return p;
}

function sideOrigin(cb: RectBoundsUm, side: Side, gap: number, box: RectBoundsUm): Vec {
  const cx = (cb.minX + cb.maxX) / 2 - (box.minX + box.maxX) / 2;
  const cy = (cb.minY + cb.maxY) / 2 - (box.minY + box.maxY) / 2;
  if (side === 'N') return { x: cx, y: cb.minY - gap - box.maxY };
  if (side === 'S') return { x: cx, y: cb.maxY + gap - box.minY };
  if (side === 'E') return { x: cb.maxX + gap - box.minX, y: cy };
  return { x: cb.minX - gap - box.maxX, y: cy };
}

function ringCandidates(cb: RectBoundsUm, sides: ReadonlyArray<Side>, gaps: ReadonlyArray<IntUm>, box: RectBoundsUm): Vec[] {
  return gaps.flatMap((gap) => sides.map((side) => sideOrigin(cb, side, gap, box)));
}

function placeBaseHeaderPins(ctx: Ctx, doc: ShieldDocument, board: BoardProfile, padsByPart: Map<string, ResolvedPad[]>, center: PointUm): void {
  for (const part of doc.parts) {
    if (part.role !== 'base-header') continue;
    const pads = padsByPart.get(part.id) ?? [];
    if (pads.length === 0) continue;
    const hdr = board.mechanical?.headers.find((h) => h.id === (part.baseHeaderId || part.refDes));
    const { normal } = rowGeometry(pads, center);
    const rotationDeg = normalRotationDeg(normal);
    for (const pad of pads) {
      const text = shortenBoardPinLabel(hdr?.pins[Number(pad.padId) - 1] ?? pad.padName);
      if (!text) continue;
      const shape = makeShape(text, 'pin', rotationDeg, false);
      const opposite = { x: -normal.x, y: -normal.y };
      const candidates = [pinOrigin(pad, normal, shape.box), pinOrigin(pad, opposite, shape.box)];
      place(ctx, `${part.id}:pin:${pad.padId}`, part.id, 'F.SilkS', shape, candidates, part.id);
    }
  }
}

function placeConnectorPins(ctx: Ctx, doc: ShieldDocument, padsByPart: Map<string, ResolvedPad[]>, center: PointUm): void {
  const nets = new Map(doc.nets.map((n) => [n.id, n]));
  for (const part of doc.parts) {
    if (part.role === 'base-header') continue;
    // #78: every connector by its electrical model (jumpers and test points are not), plus every module bridge
    const fp = getFootprintDef(part.footprintId);
    if (part.role !== 'module-bridge' && fp?.electrical.modelKind !== 'connector') continue;
    const pads = (padsByPart.get(part.id) ?? []).filter((p) => p.kind !== 'npth');
    if (pads.length === 0) continue;
    const layer: AutoSilkscreenLayer = part.side === 'bottom' ? 'B.SilkS' : 'F.SilkS';
    // #76: connector labels clear the part's own body; module sockets keep the 1.9 mm rule (inside their outline)
    const body = fp && part.role !== 'module-bridge' ? footprintSilkBodyLocalUm(fp) : null;
    const { normal, centroid } = rowGeometry(pads, center);
    const rotationDeg = normalRotationDeg(normal);
    for (const pad of pads) {
      const net = nets.get(pad.netId);
      // The plus pin of a servo is called 5V. With a battery of its own it carries another voltage: then its net is printed.
      const name = net?.ownSupply && /5V$/.test(pad.padName) ? '' : pad.padName;
      const text = shortenConnectorPinLabel(name, net?.label || net?.id);
      if (!text) continue;
      const away = normal.x * (pad.xUm - centroid.x) + normal.y * (pad.yUm - centroid.y);
      const dir = away < -50 ? { x: -normal.x, y: -normal.y } : normal;
      const shape = makeShape(text, 'pin', rotationDeg, part.side === 'bottom');
      place(ctx, `${part.id}:pin:${pad.padId}`, part.id, layer, shape, connectorPinCandidates(part, body, pad, dir, shape.box), part.id);
    }
  }
}

function placeNamesAndValues(ctx: Ctx, doc: ShieldDocument): void {
  const allSides: ReadonlyArray<Side> = ['N', 'S', 'E', 'W'];
  for (const part of doc.parts) {
    if (part.role && NO_LABEL_ROLES.has(part.role)) continue;
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    const cb = getPartCourtyardBoundsUm(part, fp);
    const layer: AutoSilkscreenLayer = part.side === 'bottom' ? 'B.SilkS' : 'F.SilkS';
    const mirror = part.side === 'bottom';
    const ref = sanitizeSilkText(part.refDes).slice(0, 12);
    let refSide: Side | null = null;
    let refRect: RectBoundsUm | null = null;
    if (ref) {
      const shape = makeShape(ref, 'refdes', 0, mirror);
      const p = place(ctx, `${part.id}:refdes`, part.id, layer, shape, ringCandidates(cb, allSides, COURTYARD_GAPS_UM, shape.box), null);
      if (p) {
        refSide = allSides[p.index % allSides.length];
        refRect = p.rect;
      }
    }
    const value = compactSilkValueLabel(part.valueLabel);
    if (!value || value === ref) continue;
    const shape = makeShape(value, 'value', 0, mirror);
    const sides = (['S', 'N', 'E', 'W'] as const).filter((s) => s !== refSide);
    const cands: Vec[] = ringCandidates(cb, sides, COURTYARD_GAPS_UM.slice(0, 1), shape.box);
    if (refRect && parseHolderFootprintId(part.footprintId)) {
      // A holder is often as wide as the board: then the value stands beside the name, not across the outline (#165)
      cands.push(...ringCandidates(refRect, ['E', 'W'], [NAME_TO_VALUE_GAP_UM], shape.box));
    }
    if (refRect) {
      cands.push({
        x: (refRect.minX + refRect.maxX) / 2 - (shape.box.minX + shape.box.maxX) / 2,
        y: refRect.maxY + LABEL_TO_LABEL_GAP_UM + 1 - shape.box.minY
      });
    }
    cands.push(...ringCandidates(cb, sides, COURTYARD_GAPS_UM.slice(1), shape.box));
    place(ctx, `${part.id}:value`, part.id, layer, shape, cands, null);
  }
}

function placeAllLabels(doc: ShieldDocument, board: BoardProfile): Ctx {
  const outline = resolveEffectiveOutline(doc).outline;
  const ob = getOutlineBoundsUm(outline.polygon);
  const center: PointUm = { xUm: Math.round((ob.minX + ob.maxX) / 2), yUm: Math.round((ob.minY + ob.maxY) / 2) };
  const ctx: Ctx = {
    outline,
    outlineVerts: [...outline.polygon, ...outline.cutouts.flatMap((c) => c.polygon)],
    hard: { 'F.SilkS': [], 'B.SilkS': [] },
    soft: { 'F.SilkS': [], 'B.SilkS': [] },
    out: [],
    omitted: []
  };

  const pads = resolveAllPads(doc);
  const padsByPart = new Map<string, ResolvedPad[]>();
  for (const pad of pads) {
    const list = padsByPart.get(pad.partId);
    if (list) list.push(pad);
    else padsByPart.set(pad.partId, [pad]);
    const r = padObstacle(pad);
    if (pad.kind !== 'smd' || pad.layers.includes('F.Cu')) ctx.hard['F.SilkS'].push(r);
    if (pad.kind !== 'smd' || pad.layers.includes('B.Cu')) ctx.hard['B.SilkS'].push(r);
  }
  for (const v of doc.vias) {
    const h = Math.ceil(v.diameterUm / 2) + SILK_TO_PAD_CLEARANCE_UM;
    const r = { minX: v.xUm - h, minY: v.yUm - h, maxX: v.xUm + h, maxY: v.yUm + h };
    ctx.hard['F.SilkS'].push(r);
    ctx.hard['B.SilkS'].push(r);
  }
  for (const part of doc.parts) {
    const fp = getFootprintDef(part.footprintId);
    if (!fp) continue;
    ctx.soft[part.side === 'bottom' ? 'B.SilkS' : 'F.SilkS'].push({ partId: part.id, rect: getPartCourtyardBoundsUm(part, fp) });
  }

  placeBaseHeaderPins(ctx, doc, board, padsByPart, center);
  placeConnectorPins(ctx, doc, padsByPart, center);
  placeNamesAndValues(ctx, doc);
  return ctx;
}

/** Placed and omitted labels, both filtered by `doc.silkscreenOptions` (a kind switched off is neither printed nor reported). */
function buildLayout(doc: ShieldDocument, board: BoardProfile): { labels: AutoSilkscreenLabel[]; omitted: AutoSilkscreenOmission[] } {
  const opts = resolveSilkscreenOptions(doc);
  const shown = (kind: AutoSilkscreenLabelKind): boolean =>
    kind === 'pin' ? opts.showPinLabels : kind === 'refdes' ? opts.showNames : opts.showValues;
  const ctx = placeAllLabels(doc, board);
  return { labels: ctx.out.filter((l) => shown(l.kind)), omitted: ctx.omitted.filter((o) => shown(o.kind)) };
}

/**
 * Pure generator of all automatic silkscreen labels for a shield (#75). Every label kind is
 * placed first and then filtered by `doc.silkscreenOptions`, so switching one kind off never
 * moves the others. Placement order: base-header pins, connector/module pins, RefDes + value.
 */
export function buildAutoSilkscreenLabels(doc: ShieldDocument, board: BoardProfile): AutoSilkscreenLabel[] {
  return buildLayout(doc, board).labels;
}

const LAYOUT_CACHE = new WeakMap<ShieldDocument, { readonly board: BoardProfile; readonly layout: AutoSilkscreenLayout }>();

/** Memoised placed + omitted labels (one computation per immutable document version and board). */
export function getAutoSilkscreenLayout(doc: ShieldDocument, board: BoardProfile): AutoSilkscreenLayout {
  const hit = LAYOUT_CACHE.get(doc);
  if (hit && hit.board === board) return hit.layout;
  const layout = buildLayout(doc, board);
  LAYOUT_CACHE.set(doc, { board, layout });
  return layout;
}

/** Memoised `buildAutoSilkscreenLabels`. */
export function getAutoSilkscreenLabels(doc: ShieldDocument, board: BoardProfile): ReadonlyArray<AutoSilkscreenLabel> {
  return getAutoSilkscreenLayout(doc, board).labels;
}
