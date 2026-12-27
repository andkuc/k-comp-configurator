// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Group Selection, Multi-Object Edit Commands, Ripup Graph Traversal, Pour Unpour & Ruler Metrics (100% DOM-Free)
import type {
  IntUm,
  PlacedShieldPart,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldTraceSegment,
  ShieldVia
} from '../../types';
import type { ShieldCommand } from './commands';
import { getZonePolygonUm } from './copper-pour';
import { getFootprintDef } from './footprints';
import { flipGraphicItem, getGraphicBoundsUm, translateGraphicItem } from './graphics-geom';
import { getPartCourtyardBoundsUm } from './model';
import { distPointsUm, pointToSegmentDistUm, type ResolvedPad } from './routing/geom';

export interface ShieldGroupSelection {
  readonly partIds: ReadonlyArray<string>;
  readonly traceIds: ReadonlyArray<string>;
  readonly viaIds: ReadonlyArray<string>;
  readonly graphicIds?: ReadonlyArray<string>;
}

export interface ShieldRulerMetrics {
  readonly dxUm: IntUm;
  readonly dyUm: IntUm;
  readonly distUm: IntUm;
  readonly angleDeg: number;
}

export const EMPTY_GROUP_SELECTION: Readonly<ShieldGroupSelection> = {
  partIds: [],
  traceIds: [],
  viaIds: [],
  graphicIds: []
};

export function countGroupSelectionItems(sel: ShieldGroupSelection): number {
  return sel.partIds.length + sel.traceIds.length + sel.viaIds.length + (sel.graphicIds?.length ?? 0);
}

export function isGroupSelectionEmpty(sel: ShieldGroupSelection): boolean {
  return countGroupSelectionItems(sel) === 0;
}

function toggleSetItems(base: ReadonlyArray<string>, hits: ReadonlyArray<string>): string[] {
  const set = new Set(base);
  for (const id of hits) {
    if (set.has(id)) set.delete(id);
    else set.add(id);
  }
  return Array.from(set);
}

export function selectGroupInRect(
  doc: ShieldDocument,
  rawX1Um: IntUm,
  rawY1Um: IntUm,
  rawX2Um: IntUm,
  rawY2Um: IntUm,
  existing: ShieldGroupSelection = EMPTY_GROUP_SELECTION,
  mode: 'replace' | 'toggle' = 'replace'
): ShieldGroupSelection {
  const minX = Math.min(rawX1Um, rawX2Um);
  const maxX = Math.max(rawX1Um, rawX2Um);
  const minY = Math.min(rawY1Um, rawY2Um);
  const maxY = Math.max(rawY1Um, rawY2Um);

  const hitParts: string[] = [];
  for (const part of doc.parts) {
    if (part.locked) continue;
    const cb = getPartCourtyardBoundsUm(part, getFootprintDef(part.footprintId));
    const overlaps = !(cb.maxX < minX || cb.minX > maxX || cb.maxY < minY || cb.minY > maxY);
    if (overlaps) hitParts.push(part.id);
  }

  const hitTraces: string[] = [];
  for (const tr of doc.traces) {
    const tMinX = Math.min(tr.x1Um, tr.x2Um);
    const tMaxX = Math.max(tr.x1Um, tr.x2Um);
    const tMinY = Math.min(tr.y1Um, tr.y2Um);
    const tMaxY = Math.max(tr.y1Um, tr.y2Um);
    if (!(tMaxX < minX || tMinX > maxX || tMaxY < minY || tMinY > maxY)) {
      hitTraces.push(tr.id);
    }
  }

  const hitVias: string[] = [];
  for (const v of doc.vias) {
    if (v.xUm >= minX && v.xUm <= maxX && v.yUm >= minY && v.yUm <= maxY) {
      hitVias.push(v.id);
    }
  }

  const hitGraphics: string[] = [];
  for (const g of doc.graphics) {
    const gb = getGraphicBoundsUm(g);
    if (!(gb.maxX < minX || gb.minX > maxX || gb.maxY < minY || gb.minY > maxY)) {
      hitGraphics.push(g.id);
    }
  }

  if (mode === 'toggle') {
    return {
      partIds: toggleSetItems(existing.partIds, hitParts),
      traceIds: toggleSetItems(existing.traceIds, hitTraces),
      viaIds: toggleSetItems(existing.viaIds, hitVias),
      graphicIds: toggleSetItems(existing.graphicIds ?? [], hitGraphics)
    };
  }
  return { partIds: hitParts, traceIds: hitTraces, viaIds: hitVias, graphicIds: hitGraphics };
}

export function cmdMoveGroup(
  sel: ShieldGroupSelection,
  dxUm: IntUm,
  dyUm: IntUm
): ShieldCommand {
  const partSet = new Set(sel.partIds);
  const traceSet = new Set(sel.traceIds);
  const viaSet = new Set(sel.viaIds);
  const graphicSet = new Set(sel.graphicIds ?? []);
  const dx = Math.round(dxUm);
  const dy = Math.round(dyUm);
  const shift = (doc: ShieldDocument, sx: IntUm, sy: IntUm): ShieldDocument => ({
    ...doc,
    parts: doc.parts.map((p) =>
      partSet.has(p.id) && !p.locked ? { ...p, xUm: p.xUm + sx, yUm: p.yUm + sy } : p
    ),
    traces: doc.traces.map((t) =>
      traceSet.has(t.id)
        ? { ...t, x1Um: t.x1Um + sx, y1Um: t.y1Um + sy, x2Um: t.x2Um + sx, y2Um: t.y2Um + sy }
        : t
    ),
    vias: doc.vias.map((v) => (viaSet.has(v.id) ? { ...v, xUm: v.xUm + sx, yUm: v.yUm + sy } : v)),
    graphics: doc.graphics.map((g) => (graphicSet.has(g.id) ? translateGraphicItem(g, sx, sy) : g))
  });
  return {
    label: `Move Group (${countGroupSelectionItems(sel)})`,
    apply: (doc) => shift(doc, dx, dy),
    undo: (doc) => shift(doc, -dx, -dy)
  };
}

export function cmdRotateGroup(
  docSnapshot: ShieldDocument,
  sel: ShieldGroupSelection,
  deltaDeg: number,
  snapStepUm: IntUm = 100
): ShieldCommand {
  const partSet = new Set(sel.partIds);
  const targets = docSnapshot.parts.filter((p) => partSet.has(p.id) && !p.locked);
  const prevState = new Map<string, { xUm: IntUm; yUm: IntUm; rotationDeg: number }>();
  const nextState = new Map<string, { xUm: IntUm; yUm: IntUm; rotationDeg: number }>();

  const cx = targets.length > 1 ? Math.round(targets.reduce((a, p) => a + p.xUm, 0) / targets.length) : 0;
  const cy = targets.length > 1 ? Math.round(targets.reduce((a, p) => a + p.yUm, 0) / targets.length) : 0;
  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const step = Math.max(1, snapStepUm);

  for (const p of targets) {
    prevState.set(p.id, { xUm: p.xUm, yUm: p.yUm, rotationDeg: p.rotationDeg });
    const normRot = (((p.rotationDeg + deltaDeg) % 360) + 360) % 360;
    if (targets.length === 1) {
      nextState.set(p.id, { xUm: p.xUm, yUm: p.yUm, rotationDeg: normRot });
    } else {
      const rx = p.xUm - cx;
      const ry = p.yUm - cy;
      const nx = Math.round((cx + rx * cos - ry * sin) / step) * step;
      const ny = Math.round((cy + rx * sin + ry * cos) / step) * step;
      nextState.set(p.id, { xUm: nx, yUm: ny, rotationDeg: normRot });
    }
  }

  return {
    label: `Rotate Group (${targets.length})`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => {
        const nxt = nextState.get(p.id);
        return nxt ? { ...p, ...nxt } : p;
      })
    }),
    undo: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => {
        const prv = prevState.get(p.id);
        return prv ? { ...p, ...prv } : p;
      })
    })
  };
}

export function cmdFlipGroup(sel: ShieldGroupSelection): ShieldCommand {
  const partSet = new Set(sel.partIds);
  const traceSet = new Set(sel.traceIds);
  const graphicSet = new Set(sel.graphicIds ?? []);
  const toggle = (doc: ShieldDocument): ShieldDocument => ({
    ...doc,
    parts: doc.parts.map((p) =>
      partSet.has(p.id) && !p.locked ? { ...p, side: p.side === 'top' ? 'bottom' : 'top' } : p
    ),
    traces: doc.traces.map((t) =>
      traceSet.has(t.id) ? { ...t, layer: t.layer === 'F.Cu' ? 'B.Cu' : 'F.Cu' } : t
    ),
    graphics: doc.graphics.map((g) => (graphicSet.has(g.id) ? flipGraphicItem(g) : g))
  });
  return {
    label: `Flip Group (${sel.partIds.length + sel.traceIds.length + graphicSet.size})`,
    apply: toggle,
    undo: toggle
  };
}

export function cmdDeleteGroup(
  docSnapshot: ShieldDocument,
  sel: ShieldGroupSelection
): ShieldCommand {
  const partSet = new Set(sel.partIds);
  const traceSet = new Set(sel.traceIds);
  const viaSet = new Set(sel.viaIds);
  const graphicSet = new Set(sel.graphicIds ?? []);

  const removedParts: PlacedShieldPart[] = docSnapshot.parts.filter(
    (p) => partSet.has(p.id) && !p.locked && !p.sourceModuleInstanceId && !p.sourceCircuitPartId
  );
  const removedPartIds = new Set(removedParts.map((p) => p.id));
  const removedTraces: ShieldTraceSegment[] = docSnapshot.traces.filter((t) => traceSet.has(t.id));
  const removedVias: ShieldVia[] = docSnapshot.vias.filter((v) => viaSet.has(v.id));
  const removedGraphics: ShieldGraphicItem[] = docSnapshot.graphics.filter((g) => graphicSet.has(g.id));

  return {
    label: `Delete Group (${removedParts.length + removedTraces.length + removedVias.length + removedGraphics.length})`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.filter((p) => !removedPartIds.has(p.id)),
      traces: doc.traces.filter((t) => !traceSet.has(t.id)),
      vias: doc.vias.filter((v) => !viaSet.has(v.id)),
      graphics: doc.graphics.filter((g) => !graphicSet.has(g.id))
    }),
    undo: (doc) => ({
      ...doc,
      parts: [...doc.parts, ...removedParts.filter((p) => !doc.parts.some((e) => e.id === p.id))],
      traces: [...doc.traces, ...removedTraces.filter((t) => !doc.traces.some((e) => e.id === t.id))],
      vias: [...doc.vias, ...removedVias.filter((v) => !doc.vias.some((e) => e.id === v.id))],
      graphics: [...doc.graphics, ...removedGraphics.filter((g) => !doc.graphics.some((e) => e.id === g.id))]
    })
  };
}

/**
 * Traverses connected trace segments along the same net and copper layer starting from `startTraceId`,
 * stopping cleanly at pads, vias, or branch junctions (degree != 2).
 */
export function findConnectedTracePathIds(
  doc: ShieldDocument,
  startTraceId: string,
  cachedPads: ReadonlyArray<ResolvedPad> = [],
  tolUm: IntUm = 80
): string[] {
  const start = doc.traces.find((t) => t.id === startTraceId);
  if (!start) return [];

  const sameLayerTraces = doc.traces.filter(
    (t) => t.netId === start.netId && t.layer === start.layer
  );
  const isTerminalPoint = (xUm: IntUm, yUm: IntUm): boolean => {
    for (const v of doc.vias) {
      if (v.netId === start.netId && distPointsUm(xUm, yUm, v.xUm, v.yUm) <= tolUm + 200) return true;
    }
    for (const pad of cachedPads) {
      if (pad.netId === start.netId && distPointsUm(xUm, yUm, pad.xUm, pad.yUm) <= tolUm + 250) return true;
    }
    let degree = 0;
    for (const tr of sameLayerTraces) {
      if (distPointsUm(xUm, yUm, tr.x1Um, tr.y1Um) <= tolUm) degree += 1;
      if (distPointsUm(xUm, yUm, tr.x2Um, tr.y2Um) <= tolUm) degree += 1;
    }
    return degree !== 2;
  };

  const visited = new Set<string>([start.id]);
  const queue: ShieldTraceSegment[] = [start];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const endpoints: ReadonlyArray<readonly [IntUm, IntUm]> = [
      [cur.x1Um, cur.y1Um],
      [cur.x2Um, cur.y2Um]
    ];
    for (const [ex, ey] of endpoints) {
      if (isTerminalPoint(ex, ey)) continue;
      for (const cand of sameLayerTraces) {
        if (visited.has(cand.id)) continue;
        if (
          distPointsUm(ex, ey, cand.x1Um, cand.y1Um) <= tolUm ||
          distPointsUm(ex, ey, cand.x2Um, cand.y2Um) <= tolUm
        ) {
          visited.add(cand.id);
          queue.push(cand);
        }
      }
    }
  }
  return Array.from(visited);
}

export function cmdRipupCopper(
  traces: ReadonlyArray<ShieldTraceSegment>,
  vias: ReadonlyArray<ShieldVia>,
  label = 'Ripup Copper'
): ShieldCommand {
  const traceIds = new Set(traces.map((t) => t.id));
  const viaIds = new Set(vias.map((v) => v.id));
  return {
    label,
    apply: (doc) => ({
      ...doc,
      traces: doc.traces.filter((t) => !traceIds.has(t.id)),
      vias: doc.vias.filter((v) => !viaIds.has(v.id))
    }),
    undo: (doc) => ({
      ...doc,
      traces: [...doc.traces, ...traces.filter((t) => !doc.traces.some((e) => e.id === t.id))],
      vias: [...doc.vias, ...vias.filter((v) => !doc.vias.some((e) => e.id === v.id))]
    })
  };
}

export function hitTestZoneBoundary(
  doc: ShieldDocument,
  xUm: IntUm,
  yUm: IntUm,
  toleranceUm: IntUm = 900
): ShieldCopperZone | null {
  for (const zone of doc.zones) {
    const pts = getZonePolygonUm(doc, zone);
    if (pts.length < 3) continue;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (pointToSegmentDistUm(xUm, yUm, a.xUm, a.yUm, b.xUm, b.yUm) <= toleranceUm) {
        return zone;
      }
    }
  }
  return null;
}

export function cmdSetZonePoured(
  zoneId: string,
  prevPoured: boolean,
  nextPoured: boolean
): ShieldCommand {
  return {
    label: nextPoured ? `Pour ${zoneId}` : `Ripup Pour ${zoneId}`,
    apply: (doc) => ({
      ...doc,
      zones: doc.zones.map((z) => (z.id === zoneId ? { ...z, poured: nextPoured } : z))
    }),
    undo: (doc) => ({
      ...doc,
      zones: doc.zones.map((z) => (z.id === zoneId ? { ...z, poured: prevPoured } : z))
    })
  };
}

export function cmdRepourAllZones(docSnapshot: ShieldDocument): ShieldCommand {
  const prevFlags = new Map<string, boolean | undefined>();
  for (const z of docSnapshot.zones) {
    if (z.poured === false) prevFlags.set(z.id, z.poured);
  }
  return {
    label: 'Ratsnest / Re-Pour Zones',
    apply: (doc) => ({
      ...doc,
      zones: doc.zones.map((z) => (prevFlags.has(z.id) ? { ...z, poured: true } : z))
    }),
    undo: (doc) => ({
      ...doc,
      zones: doc.zones.map((z) => (prevFlags.has(z.id) ? { ...z, poured: prevFlags.get(z.id) } : z))
    })
  };
}

export function computeRulerMetrics(
  x1Um: IntUm,
  y1Um: IntUm,
  x2Um: IntUm,
  y2Um: IntUm
): ShieldRulerMetrics {
  const dxUm = Math.round(x2Um - x1Um);
  const dyUm = Math.round(y2Um - y1Um);
  const distUm = Math.round(Math.hypot(dxUm, dyUm));
  const rawDeg = (Math.atan2(dyUm, dxUm) * 180) / Math.PI;
  const angleDeg = Math.round(rawDeg * 10) / 10;
  return { dxUm, dyUm, distUm, angleDeg };
}
