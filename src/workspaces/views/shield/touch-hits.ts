// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Touch Hit-Testing (#96): what a finger means at a canvas point. The mouse order first, then whatever is nearest
// within reach. DOM-free, all points in CSS canvas pixels.
import type { PlacedShieldPart, ShieldCopperZone, ShieldGraphicItem } from '../../../types';
import {
  distPointsUm,
  getEditableBaseRectUm,
  getFootprintDef,
  getGraphicBoundsUm,
  getPartCourtyardBoundsUm,
  hitTestGraphicItem,
  isGroupSelectionEmpty,
  pointToSegmentDistUm,
  type OutlineResizeHandle,
  type RectBoundsUm,
  type ResolvedPad
} from '../../../core/shield';
import { hitTestOutlineHandle, isOutlineResizeEnabled } from './outline-handles';
import type { ShieldSessionStore } from './session-store';
import type { ShieldCopperHit } from './session-tools';

/** A tap counts for the nearest thing up to this far away (px). */
export const TOUCH_REACH_PX = 12;
/** Frame and handles of an armed outline, for a finger (px). */
export const OUTLINE_REACH_PX = 22;

export interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

export type ShieldHit =
  | { readonly kind: 'part'; readonly part: PlacedShieldPart; readonly pad: ResolvedPad | null }
  | { readonly kind: 'copper'; readonly copper: ShieldCopperHit }
  | { readonly kind: 'graphic'; readonly graphic: ShieldGraphicItem }
  | { readonly kind: 'zone'; readonly zone: ShieldCopperZone }
  | { readonly kind: 'outline'; readonly handle: OutlineResizeHandle };

const reachUm = (store: ShieldSessionStore, px: number): number => (px / store.viewport.pxPerMm) * 1000;

function rectDistance(r: RectBoundsUm, x: number, y: number): number {
  return Math.hypot(Math.max(r.minX - x, 0, x - r.maxX), Math.max(r.minY - y, 0, y - r.maxY));
}

const partDistance = (part: PlacedShieldPart, x: number, y: number): number =>
  rectDistance(getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId)), x, y);

/** Nearest pad within reach; `accepts` narrows it down (net, layer, part). */
export function nearestPad(
  store: ShieldSessionStore,
  at: CanvasPoint,
  accepts: (pad: ResolvedPad) => boolean = () => true,
  reachPx = TOUCH_REACH_PX
): ResolvedPad | null {
  const w = store.screenToWorldUm(at.x, at.y);
  let best: ResolvedPad | null = null;
  let bestDist = reachUm(store, reachPx);
  for (const pad of store.cachedPads) {
    const d = distPointsUm(w.xUm, w.yUm, pad.xUm, pad.yUm);
    if (d > bestDist || !accepts(pad)) continue;
    best = pad;
    bestDist = d;
  }
  return best;
}

/** Nearest visible trace or via within reach. */
export function nearestCopper(store: ShieldSessionStore, at: CanvasPoint): { hit: ShieldCopperHit; distUm: number } | null {
  if (!store.doc) return null;
  const { xUm, yUm } = store.screenToWorldUm(at.x, at.y);
  let best: { hit: ShieldCopperHit; distUm: number } | null = null;
  const offer = (hit: ShieldCopperHit, distUm: number): void => {
    if (distUm <= reachUm(store, TOUCH_REACH_PX) && (!best || distUm < best.distUm)) best = { hit, distUm };
  };
  for (const via of store.doc.vias) {
    offer({ kind: 'via', via }, Math.max(0, distPointsUm(xUm, yUm, via.xUm, via.yUm) - via.diameterUm / 2));
  }
  for (const trace of store.doc.traces) {
    if (!store.layerVisibility[trace.layer]) continue;
    const d = pointToSegmentDistUm(xUm, yUm, trace.x1Um, trace.y1Um, trace.x2Um, trace.y2Um) - trace.widthUm / 2;
    // Of two layers on top of each other the active one counts
    offer({ kind: 'trace', trace }, Math.max(0, d) + (trace.layer === store.activeLayer ? 0 : 1));
  }
  return best;
}

/** Distance to the outline frame (µm), `null` while the outline cannot be resized. */
function outlineDistance(store: ShieldSessionStore, xUm: number, yUm: number): number | null {
  if (!store.doc || !isOutlineResizeEnabled(store)) return null;
  const r = getEditableBaseRectUm(store.doc.outline);
  const outside = rectDistance(r, xUm, yUm);
  return outside > 0 ? outside : Math.min(xUm - r.minX, r.maxX - xUm, yUm - r.minY, r.maxY - yUm);
}

/** The frame edge or corner under a finger. */
export function outlineHandleAt(store: ShieldSessionStore, at: CanvasPoint, reachPx = OUTLINE_REACH_PX): OutlineResizeHandle | null {
  return hitTestOutlineHandle(store, at.x, at.y, reachPx, reachPx);
}

/** What a tap or a long-press at this point is about. */
export function hitTestTouch(store: ShieldSessionStore, at: CanvasPoint): ShieldHit | null {
  if (!store.doc) return null;
  const { xUm, yUm } = store.screenToWorldUm(at.x, at.y);
  const asPart = (part: PlacedShieldPart): ShieldHit => ({ kind: 'part', part, pad: nearestPad(store, at, (p) => p.partId === part.id) });

  const exactPart = store.hitTestPart(xUm, yUm);
  if (exactPart) return asPart(exactPart);

  const reach = reachUm(store, TOUCH_REACH_PX);
  let best: { hit: ShieldHit; distUm: number } | null = null;
  const offer = (hit: ShieldHit, distUm: number): void => {
    if (distUm <= reach && (!best || distUm < best.distUm)) best = { hit, distUm };
  };
  const copper = nearestCopper(store, at);
  if (copper) offer({ kind: 'copper', copper: copper.hit }, copper.distUm);
  for (const part of store.doc.parts) if (!part.locked) offer(asPart(part), partDistance(part, xUm, yUm));
  // Graphics only answer "within this tolerance", so their distance comes in thirds of the reach
  for (const share of [0, 1 / 3, 2 / 3, 1]) {
    const graphic = [...store.doc.graphics].reverse().find(
      (g) => store.layerVisibility[g.layer] && hitTestGraphicItem(g, xUm, yUm, Math.round(reach * share))
    );
    if (!graphic) continue;
    offer({ kind: 'graphic', graphic }, reach * share);
    break;
  }
  const frame = outlineDistance(store, xUm, yUm);
  const handle = frame === null ? null : outlineHandleAt(store, at, TOUCH_REACH_PX);
  if (frame !== null && handle) offer({ kind: 'outline', handle }, frame);
  const nearest = (best as { hit: ShieldHit; distUm: number } | null)?.hit;
  if (nearest) return nearest;
  // Below everything else there is copper nearly everywhere. A group has no areas, there it is still empty board (#204)
  const zone = store.toolMode === 'group' ? null : store.hitTestZone(xUm, yUm, TOUCH_REACH_PX);
  return zone && { kind: 'zone', zone };
}

export type ShieldMovable =
  | { readonly kind: 'part'; readonly id: string; readonly xUm: number; readonly yUm: number; readonly box: RectBoundsUm }
  | { readonly kind: 'graphic'; readonly id: string; readonly xUm: number; readonly yUm: number; readonly box: RectBoundsUm }
  | { readonly kind: 'group'; readonly xUm: number; readonly yUm: number; readonly box: RectBoundsUm };

const unite = (boxes: RectBoundsUm[]): RectBoundsUm => ({
  minX: Math.min(...boxes.map((b) => b.minX)),
  minY: Math.min(...boxes.map((b) => b.minY)),
  maxX: Math.max(...boxes.map((b) => b.maxX)),
  maxY: Math.max(...boxes.map((b) => b.maxY))
});

/** The selection, if it can be moved: position (for a group that of its first item) and box in world units. */
export function getMovableSelection(store: ShieldSessionStore): ShieldMovable | null {
  const { doc, groupSelection } = store;
  if (!doc) return null;
  if (store.toolMode === 'group') {
    if (isGroupSelectionEmpty(groupSelection)) return null;
    const parts = doc.parts.filter((p) => groupSelection.partIds.includes(p.id));
    const vias = doc.vias.filter((v) => groupSelection.viaIds.includes(v.id));
    const traces = doc.traces.filter((tr) => groupSelection.traceIds.includes(tr.id));
    const graphics = doc.graphics.filter((g) => groupSelection.graphicIds?.includes(g.id));
    const anchors = [
      ...[...parts, ...vias, ...graphics].map(({ xUm, yUm }) => ({ xUm, yUm })),
      ...traces.map((tr) => ({ xUm: tr.x1Um, yUm: tr.y1Um }))
    ];
    if (anchors.length === 0) return null;
    const box = unite([
      ...parts.map((p) => getPartCourtyardBoundsUm(p, getFootprintDef(p.footprintId))),
      ...graphics.map(getGraphicBoundsUm),
      ...vias.map((v) => ({ minX: v.xUm, minY: v.yUm, maxX: v.xUm, maxY: v.yUm })),
      ...traces.map((tr) => ({
        minX: Math.min(tr.x1Um, tr.x2Um), minY: Math.min(tr.y1Um, tr.y2Um), maxX: Math.max(tr.x1Um, tr.x2Um), maxY: Math.max(tr.y1Um, tr.y2Um)
      }))
    ]);
    return { kind: 'group', ...anchors[0], box };
  }
  if (store.toolMode !== 'select' && store.toolMode !== 'rotate') return null;
  const part = store.getSelectedPart();
  if (part) {
    if (part.locked) return null;
    return { kind: 'part', id: part.id, xUm: part.xUm, yUm: part.yUm, box: getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId)) };
  }
  const graphic = store.getSelectedGraphic();
  if (!graphic) return null;
  const first = graphic.points?.[0] ?? graphic;
  return { kind: 'graphic', id: graphic.id, xUm: first.xUm, yUm: first.yUm, box: getGraphicBoundsUm(graphic) };
}

export function isInGroup(store: ShieldSessionStore, hit: ShieldHit): boolean {
  const { partIds, traceIds, viaIds, graphicIds } = store.groupSelection;
  if (hit.kind === 'part') return partIds.includes(hit.part.id);
  if (hit.kind === 'graphic') return Boolean(graphicIds?.includes(hit.graphic.id));
  if (hit.kind === 'outline' || hit.kind === 'zone') return false;
  return hit.copper.kind === 'via' ? viaIds.includes(hit.copper.via.id) : traceIds.includes(hit.copper.trace.id);
}

/** A tap with the group tool: in or out. Locked parts stay out, as with the selection box. */
export function toggleInGroup(store: ShieldSessionStore, hit: ShieldHit): void {
  const flip = (ids: readonly string[] | undefined, id: string): string[] =>
    ids?.includes(id) ? ids.filter((x) => x !== id) : [...(ids ?? []), id];
  const sel = store.groupSelection;
  if (hit.kind === 'part' && !hit.part.locked) store.groupSelection = { ...sel, partIds: flip(sel.partIds, hit.part.id) };
  else if (hit.kind === 'graphic') store.groupSelection = { ...sel, graphicIds: flip(sel.graphicIds, hit.graphic.id) };
  else if (hit.kind === 'copper' && hit.copper.kind === 'via') store.groupSelection = { ...sel, viaIds: flip(sel.viaIds, hit.copper.via.id) };
  else if (hit.kind === 'copper' && hit.copper.kind === 'trace') store.groupSelection = { ...sel, traceIds: flip(sel.traceIds, hit.copper.trace.id) };
  const { partIds } = store.groupSelection;
  store.selectedPartId = partIds.length === 1 ? partIds[0] : null;
}

/** Whether a finger here grabs the selection: a selected thing wins over what lies above it. */
export function hitsSelection(store: ShieldSessionStore, at: CanvasPoint): boolean {
  const sel = getMovableSelection(store);
  if (!sel) return false;
  const { xUm, yUm } = store.screenToWorldUm(at.x, at.y);
  if (sel.kind === 'part') return rectDistance(sel.box, xUm, yUm) <= reachUm(store, TOUCH_REACH_PX);
  if (sel.kind === 'graphic') {
    const g = store.getSelectedGraphic();
    return Boolean(g && hitTestGraphicItem(g, xUm, yUm, Math.round(reachUm(store, TOUCH_REACH_PX))));
  }
  const hit = hitTestTouch(store, at);
  return Boolean(hit && isInGroup(store, hit));
}
