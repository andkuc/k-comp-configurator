// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure DOM-Free Flexible Shield Outline Editor (Clipper2 Boolean Auto-Cutouts, Minimum Web, Header-Safe Clamping & Board-Hole Sync)
import {
  FillRule,
  area,
  difference,
  type Path64,
  type Paths64,
  type PolyPath64
} from 'clipper2-ts';
import type {
  BoardProfile,
  IntUm,
  MechanicalKeepOutZone,
  PlacedShieldPart,
  PointUm,
  ShieldBoardOutline,
  ShieldDocument,
  ShieldOutlineRectUm
} from '../../types';
import { ensureMountingHoleFootprint, getFootprintDef } from './footprints';
import { getOutlineBoundsUm, getPartCourtyardBoundsUm, mmToUm } from './model';
import { clampCornerRadiusUm, filletShieldOutline, removeRedundantVerticesUm, type FilletProtection } from './outline-fillet';
import { pointInBoardUm } from './routing/geom';
import { MIN_WEB_UM, buildShieldMaterialPaths, enforceMinimumWebUm, materialAreaInRectUm2 } from './shield-material';

export type OutlineResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface OverlappingKeepOutInfo {
  readonly id: string;
  readonly reason: string;
  readonly kind: MechanicalKeepOutZone['kind'];
  readonly cutoutActive: boolean;
}

const HEADER_MARGIN_UM: IntUm = 2200;
/** Copper margin around mating header courtyards that auto-cutouts and convex fillets never touch. */
export const HEADER_CUTOUT_PROTECT_UM: IntUm = 1400;
const KEEPOUT_CLEARANCE_UM: IntUm = 1000;
const MIN_BOARD_SPAN_UM: IntUm = 15000;
/** A keep-out counts as cut out on a fixed preset outline when less than this share of it lies under PCB material. */
const PRESET_OPEN_MAX_MATERIAL_SHARE = 0.5;

function rectToPath64(r: ShieldOutlineRectUm): Path64 {
  return [
    { x: Math.round(r.minX), y: Math.round(r.minY) },
    { x: Math.round(r.maxX), y: Math.round(r.minY) },
    { x: Math.round(r.maxX), y: Math.round(r.maxY) },
    { x: Math.round(r.minX), y: Math.round(r.maxY) }
  ];
}

function fromPath64(path: Path64): PointUm[] {
  return path.map((p) => ({ xUm: Math.round(p.x), yUm: Math.round(p.y) }));
}

function rectsOverlap(a: ShieldOutlineRectUm, b: ShieldOutlineRectUm, padUm = 0): boolean {
  return !(
    a.maxX + padUm <= b.minX ||
    a.minX - padUm >= b.maxX ||
    a.maxY + padUm <= b.minY ||
    a.minY - padUm >= b.maxY
  );
}

/** Returns the editable outer bounding box of the current Shield outline. */
export function getEditableBaseRectUm(outline: ShieldBoardOutline): ShieldOutlineRectUm {
  if (outline.baseRectUm) return outline.baseRectUm;
  const b = getOutlineBoundsUm(outline.polygon);
  return { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY };
}

/** Computes the minimum bounding box required to keep all locked base-board headers safely inside the Shield. */
export function getProtectedHeadersBoundsUm(doc: ShieldDocument): ShieldOutlineRectUm | null {
  const hdrs = doc.parts.filter((p) => p.role === 'base-header');
  if (hdrs.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const h of hdrs) {
    const cb = getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId));
    if (cb.minX < minX) minX = cb.minX;
    if (cb.minY < minY) minY = cb.minY;
    if (cb.maxX > maxX) maxX = cb.maxX;
    if (cb.maxY > maxY) maxY = cb.maxY;
  }
  return {
    minX: Math.round(minX - HEADER_MARGIN_UM),
    minY: Math.round(minY - HEADER_MARGIN_UM),
    maxX: Math.round(maxX + HEADER_MARGIN_UM),
    maxY: Math.round(maxY + HEADER_MARGIN_UM)
  };
}

function getHeaderCourtyardsUm(doc: ShieldDocument): ShieldOutlineRectUm[] {
  return doc.parts
    .filter((p) => p.role === 'base-header')
    .map((h) => getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId)));
}

/** Mating header courtyards grown by `HEADER_CUTOUT_PROTECT_UM`: material auto-cutouts never remove. */
export function getHeaderProtectRectsUm(doc: ShieldDocument): ShieldOutlineRectUm[] {
  const m = HEADER_CUTOUT_PROTECT_UM;
  return getHeaderCourtyardsUm(doc).map((c) => ({ minX: c.minX - m, minY: c.minY - m, maxX: c.maxX + m, maxY: c.maxY + m }));
}

/** Convex corner fillets keep `HEADER_CUTOUT_PROTECT_UM` (Euclidean) of material around every header courtyard. */
export function getHeaderFilletProtection(doc: ShieldDocument): FilletProtection {
  return { rects: getHeaderCourtyardsUm(doc), marginUm: HEADER_CUTOUT_PROTECT_UM };
}

/** Clamps a proposed Shield rectangle so mating headers stay safely inside and dimensions remain valid. */
export function clampShieldRectUm(
  raw: ShieldOutlineRectUm,
  doc: ShieldDocument,
  board: BoardProfile
): ShieldOutlineRectUm {
  const mech = board.mechanical;
  const maxExtUm = 45000;
  const limMinX = -maxExtUm;
  const limMinY = -maxExtUm;
  const limMaxX = mech ? mmToUm(mech.widthMm) + maxExtUm : 200000;
  const limMaxY = mech ? mmToUm(mech.heightMm) + maxExtUm : 200000;

  let minX = Math.max(limMinX, Math.min(limMaxX - MIN_BOARD_SPAN_UM, Math.round(raw.minX)));
  let minY = Math.max(limMinY, Math.min(limMaxY - MIN_BOARD_SPAN_UM, Math.round(raw.minY)));
  let maxX = Math.max(minX + MIN_BOARD_SPAN_UM, Math.min(limMaxX, Math.round(raw.maxX)));
  let maxY = Math.max(minY + MIN_BOARD_SPAN_UM, Math.min(limMaxY, Math.round(raw.maxY)));

  const prot = getProtectedHeadersBoundsUm(doc);
  if (prot) {
    minX = Math.min(minX, prot.minX);
    minY = Math.min(minY, prot.minY);
    maxX = Math.max(maxX, prot.maxX);
    maxY = Math.max(maxY, prot.maxY);
  }
  return { minX, minY, maxX, maxY };
}

/** Determines whether a board keep-out zone is a candidate for mechanical PCB cutout on the given Shield topology. */
export function isMechanicalCutoutCandidate(
  zone: MechanicalKeepOutZone,
  board: BoardProfile,
  topology: ShieldBoardOutline['topology']
): boolean {
  if (zone.kind === 'copper') return false;
  if (topology !== 'top-shield') {
    return zone.side === 'both';
  }
  const stackMm = board.mechanical?.headers[0]?.matingStackHeightMm ?? 11;
  if (zone.side === 'both') return true;
  if (zone.kind === 'height' && (zone.componentHeightMm ?? 0) >= stackMm - 0.5) return true;
  return false;
}

function zoneToRectUm(z: MechanicalKeepOutZone, padUm = 0): ShieldOutlineRectUm {
  return {
    minX: mmToUm(z.xMm) - padUm,
    minY: mmToUm(z.yMm) - padUm,
    maxX: mmToUm(z.xMm + z.widthMm) + padUm,
    maxY: mmToUm(z.yMm + z.heightMm) + padUm
  };
}

/** Keep-outs the auto-cutout path subtracts (zone + `KEEPOUT_CLEARANCE_UM`) for the given outline settings. */
function activeKeepOutRectsUm(board: BoardProfile, topology: ShieldBoardOutline['topology'], autoOn: boolean, ignored: ReadonlySet<string>) {
  if (!autoOn) return [];
  return (board.mechanical?.keepOutZones ?? [])
    .filter((z) => !ignored.has(z.id) && isMechanicalCutoutCandidate(z, board, topology))
    .map((z) => ({ id: z.id, rect: zoneToRectUm(z, KEEPOUT_CLEARANCE_UM) }));
}

/** Lists all candidate mechanical keep-out zones overlapping the current editable Shield rectangle. */
export function listOverlappingCutoutZones(
  doc: ShieldDocument,
  board: BoardProfile
): OverlappingKeepOutInfo[] {
  const mech = board.mechanical;
  if (!mech?.keepOutZones?.length) return [];
  const baseRect = getEditableBaseRectUm(doc.outline);
  const autoOn = doc.outline.autoCutoutKeepOuts !== false;
  const ignored = new Set(doc.outline.ignoredCutoutZoneIds || []);
  const hdrRects = doc.parts
    .filter((p) => p.role === 'base-header')
    .map((h) => getPartCourtyardBoundsUm(h, getFootprintDef(h.footprintId)));
  // Fixed preset outlines (no editable base rect) carry their own notches & cutouts: report the real
  // geometry instead of the auto-cutout intent, which only applies to the rebuilt custom outline.
  const presetMaterial = doc.outline.baseRectUm
    ? null
    : buildShieldMaterialPaths(doc.outline.polygon, doc.outline.cutouts.map((c) => c.polygon));

  const out: OverlappingKeepOutInfo[] = [];
  for (const z of mech.keepOutZones) {
    if (!isMechanicalCutoutCandidate(z, board, doc.outline.topology)) continue;
    const zRect = zoneToRectUm(z, 0);
    if (!rectsOverlap(baseRect, zRect)) continue;
    // Skip only if a keep-out completely engulfs a locked mating header
    if (hdrRects.some((hr) => rectsOverlap(hr, zRect, -1000))) continue;
    out.push({
      id: z.id,
      reason: z.reason,
      kind: z.kind,
      cutoutActive: presetMaterial ? isZoneOpenInMaterial(presetMaterial, zRect) : autoOn && !ignored.has(z.id)
    });
  }
  return out;
}

function isZoneOpenInMaterial(material: Paths64, zRect: ShieldOutlineRectUm): boolean {
  const zoneArea = (zRect.maxX - zRect.minX) * (zRect.maxY - zRect.minY);
  if (zoneArea <= 0) return false;
  return materialAreaInRectUm2(material, zRect) < zoneArea * PRESET_OPEN_MAX_MATERIAL_SHARE;
}

/**
 * Rebuilds `outline.polygon` and `outline.cutouts` via `clipper2-ts` boolean difference
 * (`baseRectUm - activeKeepOuts`), removes material webs below `MIN_WEB_UM` (merging the neighbouring
 * cutouts) and automatically syncs locked board mounting holes (`MH1..MH6`) against the filleted outline.
 */
export function rebuildShieldOutlineFromRect(
  doc: ShieldDocument,
  board: BoardProfile,
  nextRect: ShieldOutlineRectUm,
  opts?: {
    readonly ignoredCutoutZoneIds?: ReadonlyArray<string>;
    readonly autoCutoutKeepOuts?: boolean;
    readonly cornerRadiusUm?: IntUm;
  }
): ShieldDocument {
  const clamped = clampShieldRectUm(nextRect, doc, board);
  const autoOn = opts?.autoCutoutKeepOuts ?? doc.outline.autoCutoutKeepOuts ?? true;
  const ignoredIds = opts?.ignoredCutoutZoneIds ?? doc.outline.ignoredCutoutZoneIds ?? [];
  const ignoredSet = new Set(ignoredIds);
  const cornerRadiusUm = opts?.cornerRadiusUm ?? doc.outline.cornerRadiusUm;

  const subtractPaths: Paths64 = [];
  const activeReasons: string[] = [];

  for (const { id, rect } of activeKeepOutRectsUm(board, doc.outline.topology, autoOn, ignoredSet)) {
    if (!rectsOverlap(clamped, rect)) continue;
    subtractPaths.push(rectToPath64(rect));
    activeReasons.push(id);
  }

  // Trim any keep-out cutout against locked mating headers (+1.4 mm copper margin) so headers are NEVER sliced
  const hdrProtectPaths: Paths64 = getHeaderProtectRectsUm(doc).map(rectToPath64);
  const safeSubtractPaths: Paths64 =
    subtractPaths.length > 0 && hdrProtectPaths.length > 0
      ? difference(subtractPaths, hdrProtectPaths, FillRule.NonZero)
      : subtractPaths;

  let polygon: PointUm[] = [
    { xUm: clamped.minX, yUm: clamped.minY },
    { xUm: clamped.maxX, yUm: clamped.minY },
    { xUm: clamped.maxX, yUm: clamped.maxY },
    { xUm: clamped.minX, yUm: clamped.maxY }
  ];
  const cutouts: Array<{ id: string; reason?: string; polygon: PointUm[] }> = [];

  if (safeSubtractPaths.length > 0) {
    // Material = rect − keep-outs, then drop webs < 2 mm; header protection is unioned back untouched
    const material = difference([rectToPath64(clamped)], safeSubtractPaths, FillRule.NonZero);
    const tree = enforceMinimumWebUm(material, MIN_WEB_UM, hdrProtectPaths);

    // Choose the largest outer polygon (the main Shield PCB containing the mating headers)
    let bestOuter: PolyPath64 | null = null;
    let bestArea = 0;
    for (let i = 0; i < tree.count; i++) {
      const child = tree.child(i);
      if (!child.polygon || child.polygon.length < 3) continue;
      const a = Math.abs(area(child.polygon));
      if (a > bestArea) {
        bestArea = a;
        bestOuter = child;
      }
    }

    if (bestOuter?.polygon && bestOuter.polygon.length >= 3 && bestArea >= 50_000_000) {
      // Clipper keeps collinear vertices where cut edges meet (#108): every remaining vertex is a real corner
      polygon = removeRedundantVerticesUm(fromPath64(bestOuter.polygon));
      for (let j = 0; j < bestOuter.count; j++) {
        const holeNode = bestOuter.child(j);
        if (holeNode.polygon && holeNode.polygon.length >= 3 && Math.abs(area(holeNode.polygon)) > 2_000_000) {
          cutouts.push({
            id: `AUTO_CUTOUT_${j + 1}`,
            reason: activeReasons.join(', ') || 'Keep-Out clearance',
            polygon: removeRedundantVerticesUm(fromPath64(holeNode.polygon))
          });
        }
      }
    }
  }

  const nextOutline: ShieldBoardOutline = {
    ...doc.outline,
    presetId: 'custom',
    cornerRadiusUm: clampCornerRadiusUm(cornerRadiusUm),
    polygon,
    cutouts,
    baseRectUm: clamped,
    ignoredCutoutZoneIds: [...ignoredIds],
    autoCutoutKeepOuts: autoOn
  };

  // Automatically sync locked baseboard mounting holes (MH1..MH6) that lie cleanly inside the new (filleted) outline
  const nextParts = syncBoardMountingHolesToOutline(doc.parts, board, filletShieldOutline(nextOutline, getHeaderFilletProtection(doc)).outline);
  return { ...doc, outline: nextOutline, parts: nextParts };
}

function syncBoardMountingHolesToOutline(
  parts: ReadonlyArray<PlacedShieldPart>,
  board: BoardProfile,
  outline: ShieldBoardOutline
): PlacedShieldPart[] {
  const mechHoles = board.mechanical?.mountingHoles || [];
  if (mechHoles.length === 0) return [...parts];

  const existingById = new Map<string, PlacedShieldPart>();
  const nonBoardHoles: PlacedShieldPart[] = [];
  for (const p of parts) {
    if (p.role === 'mounting-hole' && p.locked && p.id.startsWith('basemh_')) {
      existingById.set(p.id, p);
    } else {
      nonBoardHoles.push(p);
    }
  }

  const syncedHoles: PlacedShieldPart[] = [];
  for (const h of mechHoles) {
    const xUm = mmToUm(h.xMm);
    const yUm = mmToUm(h.yMm);
    const margin = Math.max(1800, Math.round((h.drillMm * 1000) / 2 + 500));
    const inside =
      pointInBoardUm(xUm, yUm, outline) &&
      pointInBoardUm(xUm - margin, yUm, outline) &&
      pointInBoardUm(xUm + margin, yUm, outline) &&
      pointInBoardUm(xUm, yUm - margin, outline) &&
      pointInBoardUm(xUm, yUm + margin, outline);
    if (!inside) continue;

    const partId = `basemh_${h.id}`;
    const prev = existingById.get(partId);
    if (prev) {
      syncedHoles.push(prev);
    } else {
      const fp = ensureMountingHoleFootprint(h);
      syncedHoles.push({
        id: partId,
        refDes: h.id,
        footprintId: fp.id,
        valueLabel: `M${h.drillMm >= 3 ? '3' : '2.5'}`,
        xUm,
        yUm,
        rotationDeg: 0,
        side: 'top',
        locked: true,
        role: 'mounting-hole',
        padNets: {}
      });
    }
  }

  return [...nonBoardHoles, ...syncedHoles];
}

/** Tight bounding box around all base headers + placed parts with clean board margin, snapped to near keep-out edges. */
export function computeCompactOutlineRectUm(doc: ShieldDocument, board: BoardProfile): ShieldOutlineRectUm {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of doc.parts) {
    if (p.role === 'mounting-hole' && p.locked) continue;
    const cb = getPartCourtyardBoundsUm(p, getFootprintDef(p.footprintId));
    if (cb.minX < minX) minX = cb.minX;
    if (cb.minY < minY) minY = cb.minY;
    if (cb.maxX > maxX) maxX = cb.maxX;
    if (cb.maxY > maxY) maxY = cb.maxY;
  }
  if (!Number.isFinite(minX)) return getEditableBaseRectUm(doc.outline);
  const pad = 3500;
  const rect = clampShieldRectUm(
    {
      minX: Math.floor((minX - pad) / 1000) * 1000,
      minY: Math.floor((minY - pad) / 1000) * 1000,
      maxX: Math.ceil((maxX + pad) / 1000) * 1000,
      maxY: Math.ceil((maxY + pad) / 1000) * 1000
    },
    doc,
    board
  );
  const o = doc.outline;
  const keepOuts = activeKeepOutRectsUm(board, o.topology, o.autoCutoutKeepOuts !== false, new Set(o.ignoredCutoutZoneIds || []));
  return clampShieldRectUm(snapRectToShallowKeepOutsUm(rect, keepOuts.map((k) => k.rect)), doc, board);
}

/**
 * Pulls each side of an auto-computed rect onto the clearance edge of a keep-out that crosses the side less
 * than `MIN_WEB_UM` deep; otherwise its cut leaves a narrow shoulder along that side (#108: 0.75 mm beside
 * `USB_B` on K-Comp V2 *Compact to Parts*). The strip dropped along that side is narrower than a minimum web.
 */
function snapRectToShallowKeepOutsUm(r: ShieldOutlineRectUm, keepOuts: ReadonlyArray<ShieldOutlineRectUm>): ShieldOutlineRectUm {
  let { minX, minY, maxX, maxY } = r;
  // Sides only move inward, so an unchanged sum means nothing moved in a pass
  for (let pass = 0, before = NaN; pass < 4 && before !== minX + minY - maxX - maxY; pass++) {
    before = minX + minY - maxX - maxY;
    for (const k of keepOuts) {
      const spanY = k.minY < maxY && k.maxY > minY;
      const spanX = k.minX < maxX && k.maxX > minX;
      if (spanY && k.minX <= minX && k.maxX > minX && k.maxX - minX < MIN_WEB_UM) minX = k.maxX;
      if (spanY && k.maxX >= maxX && k.minX < maxX && maxX - k.minX < MIN_WEB_UM) maxX = k.minX;
      if (spanX && k.minY <= minY && k.maxY > minY && k.maxY - minY < MIN_WEB_UM) minY = k.maxY;
      if (spanX && k.maxY >= maxY && k.minY < maxY && maxY - k.minY < MIN_WEB_UM) maxY = k.minY;
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Computes a full-baseboard rectangle matching `board.mechanical` dimensions. */
export function computeFullBoardOutlineRectUm(doc: ShieldDocument, board: BoardProfile): ShieldOutlineRectUm {
  const mech = board.mechanical;
  if (!mech) return getEditableBaseRectUm(doc.outline);
  return clampShieldRectUm(
    { minX: 0, minY: 0, maxX: mmToUm(mech.widthMm), maxY: mmToUm(mech.heightMm) },
    doc,
    board
  );
}

/** Applies a single edge/corner handle drag delta to a base rectangle with grid snapping. */
export function applyHandleDragToRectUm(
  orig: ShieldOutlineRectUm,
  handle: OutlineResizeHandle,
  worldXUm: IntUm,
  worldYUm: IntUm,
  snapStepUm: IntUm,
  doc: ShieldDocument,
  board: BoardProfile
): ShieldOutlineRectUm {
  const snap = (v: number): IntUm => Math.round(v / snapStepUm) * snapStepUm;
  let { minX, minY, maxX, maxY } = orig;
  if (handle.includes('w')) minX = Math.min(maxX - MIN_BOARD_SPAN_UM, snap(worldXUm));
  if (handle.includes('e')) maxX = Math.max(minX + MIN_BOARD_SPAN_UM, snap(worldXUm));
  if (handle.includes('n')) minY = Math.min(maxY - MIN_BOARD_SPAN_UM, snap(worldYUm));
  if (handle.includes('s')) maxY = Math.max(minY + MIN_BOARD_SPAN_UM, snap(worldYUm));
  return clampShieldRectUm({ minX, minY, maxX, maxY }, doc, board);
}
