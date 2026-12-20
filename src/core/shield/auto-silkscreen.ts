// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Automatic Silkscreen Labels (#75): RefDes, Compact Values & Pinout, Collision-Free and Inside the Board
import type {
  BoardProfile,
  IntUm,
  PlacedShieldPart,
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
import { footprintSilkBodyLocalUm, padToBodyEdgeUm } from './auto-silkscreen-body';
import { resolveEffectiveOutline } from './edge-cuts';
import { getFootprintDef } from './footprints';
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

const LABEL_SIZES: Readonly<Record<AutoSilkscreenLabelKind, { readonly heightUm: IntUm; readonly strokeUm: IntUm }>> = {
  refdes: { heightUm: 950, strokeUm: 150 },
  value: { heightUm: 850, strokeUm: 150 },
  pin: { heightUm: 800, strokeUm: 140 }
};
const SILK_TO_PAD_CLEARANCE_UM = 150;
const LABEL_TO_LABEL_GAP_UM = 100;
const BOARD_EDGE_INSET_UM = 250;
const PIN_LABEL_OFFSET_UM = 1900;
/** Gap between a connector's own silkscreen body and its pin labels (#76). */
const BODY_TO_PIN_LABEL_GAP_UM = 200;
const COURTYARD_GAPS_UM: ReadonlyArray<IntUm> = [150, 300, 1000, 2000];
const NO_LABEL_ROLES: ReadonlySet<string> = new Set(['mounting-hole', 'standoff', 'base-header']);
const CONNECTOR_FP_RE = /^(?:PinHeader|PinSocket|Terminal_)/;

type Side = 'N' | 'S' | 'E' | 'W';
interface Vec { readonly x: number; readonly y: number }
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

/** Text direction along a header normal, normalised to (-90°, 90°] so labels never read upside down. */
function normalRotationDeg(n: Vec): number {
  let a = (Math.atan2(n.y, n.x) * 180) / Math.PI;
  while (a <= -90) a += 180;
  while (a > 90) a -= 180;
  a = Math.round(a * 1000) / 1000 + 0; // `+ 0` turns -0 into 0
  return a < 0 ? a + 360 : a;
}

/** Origin that puts the label's near edge `offsetUm` from the pad centre along `dir`, centred across it. */
function pinOrigin(pad: ResolvedPad, dir: Vec, box: RectBoundsUm, offsetUm = PIN_LABEL_OFFSET_UM): Vec {
  const perp = { x: -dir.y, y: dir.x };
  const corners: ReadonlyArray<Vec> = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY }
  ];
  const along = corners.map((c) => c.x * dir.x + c.y * dir.y);
  const across = corners.map((c) => c.x * perp.x + c.y * perp.y);
  const shift = offsetUm - Math.min(...along);
  const mid = (Math.min(...across) + Math.max(...across)) / 2;
  return { x: pad.xUm + dir.x * shift - perp.x * mid, y: pad.yUm + dir.y * shift - perp.y * mid };
}

/** Pin label offset along `dir`: 1.9 mm, or just past the part's own silkscreen body if that reaches further (#76). */
function bodyAwareOffsetUm(part: PlacedShieldPart, body: RectBoundsUm | null, pad: ResolvedPad, dir: Vec): number {
  const edgeUm = body ? padToBodyEdgeUm(part, body, pad, dir) : 0;
  return edgeUm > 0 ? Math.max(PIN_LABEL_OFFSET_UM, edgeUm + BODY_TO_PIN_LABEL_GAP_UM) : PIN_LABEL_OFFSET_UM;
}

/**
 * Connector pin label candidates (#76): just past the body along `dir`. If the body is shorter on the
 * other side (90° header: housing and pins run one way), that side comes first, so the label stays
 * next to its pad and is not covered by a mated plug; the far side is the fallback.
 */
function connectorPinCandidates(part: PlacedShieldPart, body: RectBoundsUm | null, pad: ResolvedPad, dir: Vec, box: RectBoundsUm): Vec[] {
  const fwdUm = bodyAwareOffsetUm(part, body, pad, dir);
  const main = pinOrigin(pad, dir, box, fwdUm);
  if (fwdUm === PIN_LABEL_OFFSET_UM) return [main];
  const back = { x: -dir.x, y: -dir.y };
  const backUm = bodyAwareOffsetUm(part, body, pad, back);
  return backUm < fwdUm ? [pinOrigin(pad, back, box, backUm), main] : [main];
}

function rowGeometry(pads: ReadonlyArray<ResolvedPad>, toward: PointUm): { normal: Vec; centroid: Vec } {
  const centroid = {
    x: pads.reduce((s, p) => s + p.xUm, 0) / pads.length,
    y: pads.reduce((s, p) => s + p.yUm, 0) / pads.length
  };
  let far = pads[0];
  let best = 0;
  for (const p of pads) {
    const d = Math.hypot(p.xUm - pads[0].xUm, p.yUm - pads[0].yUm);
    if (d > best) {
      best = d;
      far = p;
    }
  }
  const axis = best > 0 ? { x: (far.xUm - pads[0].xUm) / best, y: (far.yUm - pads[0].yUm) / best } : { x: 1, y: 0 };
  let normal = { x: -axis.y, y: axis.x };
  if (normal.x * (toward.xUm - centroid.x) + normal.y * (toward.yUm - centroid.y) < 0) normal = { x: -normal.x, y: -normal.y };
  return { normal, centroid };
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
      const p = tryPlace(ctx, 'F.SilkS', shape, candidates, part.id);
      if (p) commit(ctx, `${part.id}:pin:${pad.padId}`, part.id, 'F.SilkS', shape, p);
    }
  }
}

function placeConnectorPins(ctx: Ctx, doc: ShieldDocument, padsByPart: Map<string, ResolvedPad[]>, center: PointUm): void {
  const netLabels = new Map(doc.nets.map((n) => [n.id, n.label || n.id]));
  for (const part of doc.parts) {
    if (part.role === 'base-header') continue;
    if (part.role !== 'module-bridge' && !CONNECTOR_FP_RE.test(part.footprintId)) continue;
    const pads = (padsByPart.get(part.id) ?? []).filter((p) => p.kind !== 'npth');
    if (pads.length === 0) continue;
    const layer: AutoSilkscreenLayer = part.side === 'bottom' ? 'B.SilkS' : 'F.SilkS';
    // #76: connector labels clear the part's own body; module sockets keep the 1.9 mm rule (inside their outline)
    const fp = part.role === 'module-bridge' ? null : getFootprintDef(part.footprintId);
    const body = fp ? footprintSilkBodyLocalUm(fp) : null;
    const { normal, centroid } = rowGeometry(pads, center);
    const rotationDeg = normalRotationDeg(normal);
    for (const pad of pads) {
      const text = shortenConnectorPinLabel(pad.padName, netLabels.get(pad.netId));
      if (!text) continue;
      const away = normal.x * (pad.xUm - centroid.x) + normal.y * (pad.yUm - centroid.y);
      const dir = away < -50 ? { x: -normal.x, y: -normal.y } : normal;
      const shape = makeShape(text, 'pin', rotationDeg, part.side === 'bottom');
      const p = tryPlace(ctx, layer, shape, connectorPinCandidates(part, body, pad, dir, shape.box), part.id);
      if (p) commit(ctx, `${part.id}:pin:${pad.padId}`, part.id, layer, shape, p);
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
      const p = tryPlace(ctx, layer, shape, ringCandidates(cb, allSides, COURTYARD_GAPS_UM, shape.box), null);
      if (p) {
        refSide = allSides[p.index % allSides.length];
        refRect = p.rect;
        commit(ctx, `${part.id}:refdes`, part.id, layer, shape, p);
      }
    }
    const value = compactSilkValueLabel(part.valueLabel);
    if (!value || value === ref) continue;
    const shape = makeShape(value, 'value', 0, mirror);
    const sides = (['S', 'N', 'E', 'W'] as const).filter((s) => s !== refSide);
    const cands: Vec[] = ringCandidates(cb, sides, COURTYARD_GAPS_UM.slice(0, 1), shape.box);
    if (refRect) {
      cands.push({
        x: (refRect.minX + refRect.maxX) / 2 - (shape.box.minX + shape.box.maxX) / 2,
        y: refRect.maxY + LABEL_TO_LABEL_GAP_UM + 1 - shape.box.minY
      });
    }
    cands.push(...ringCandidates(cb, sides, COURTYARD_GAPS_UM.slice(1), shape.box));
    const p = tryPlace(ctx, layer, shape, cands, null);
    if (p) commit(ctx, `${part.id}:value`, part.id, layer, shape, p);
  }
}

function placeAllLabels(doc: ShieldDocument, board: BoardProfile): AutoSilkscreenLabel[] {
  const outline = resolveEffectiveOutline(doc).outline;
  const ob = getOutlineBoundsUm(outline.polygon);
  const center: PointUm = { xUm: Math.round((ob.minX + ob.maxX) / 2), yUm: Math.round((ob.minY + ob.maxY) / 2) };
  const ctx: Ctx = {
    outline,
    outlineVerts: [...outline.polygon, ...outline.cutouts.flatMap((c) => c.polygon)],
    hard: { 'F.SilkS': [], 'B.SilkS': [] },
    soft: { 'F.SilkS': [], 'B.SilkS': [] },
    out: []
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
  return ctx.out;
}

/**
 * Pure generator of all automatic silkscreen labels for a shield (#75). Every label kind is
 * placed first and then filtered by `doc.silkscreenOptions`, so switching one kind off never
 * moves the others. Placement order: base-header pins, connector/module pins, RefDes + value.
 */
export function buildAutoSilkscreenLabels(doc: ShieldDocument, board: BoardProfile): AutoSilkscreenLabel[] {
  const opts = resolveSilkscreenOptions(doc);
  return placeAllLabels(doc, board).filter((l) =>
    l.kind === 'pin' ? opts.showPinLabels : l.kind === 'refdes' ? opts.showNames : opts.showValues
  );
}

const LABEL_CACHE = new WeakMap<ShieldDocument, { readonly board: BoardProfile; readonly labels: ReadonlyArray<AutoSilkscreenLabel> }>();

/** Memoised `buildAutoSilkscreenLabels` (one computation per immutable document version and board). */
export function getAutoSilkscreenLabels(doc: ShieldDocument, board: BoardProfile): ReadonlyArray<AutoSilkscreenLabel> {
  const hit = LABEL_CACHE.get(doc);
  if (hit && hit.board === board) return hit.labels;
  const labels = buildAutoSilkscreenLabels(doc, board);
  LABEL_CACHE.set(doc, { board, labels });
  return labels;
}
