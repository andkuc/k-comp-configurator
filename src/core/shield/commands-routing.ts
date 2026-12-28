// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Transactional Routing, Via, Copper-Pour & 1-Click DRC/IPC-2221 Fix Commands (100% DOM-Free)
import type {
  IntUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldTraceSegment,
  ShieldVia
} from '../../types';
import type { ShieldCommand } from './commands';

export function cmdAddRoute(
  traces: ReadonlyArray<ShieldTraceSegment>,
  vias: ReadonlyArray<ShieldVia> = [],
  label = 'Add Route'
): ShieldCommand {
  const traceIds = new Set(traces.map((t) => t.id));
  const viaIds = new Set(vias.map((v) => v.id));
  return {
    label,
    apply: (doc: ShieldDocument) => ({
      ...doc,
      traces: [...doc.traces, ...traces.filter((t) => !doc.traces.some((e) => e.id === t.id))],
      vias: [...doc.vias, ...vias.filter((v) => !doc.vias.some((e) => e.id === v.id))]
    }),
    undo: (doc: ShieldDocument) => ({
      ...doc,
      traces: doc.traces.filter((t) => !traceIds.has(t.id)),
      vias: doc.vias.filter((v) => !viaIds.has(v.id))
    })
  };
}

export function cmdDeleteTrace(trace: ShieldTraceSegment): ShieldCommand {
  return {
    label: `Delete Trace ${trace.netId}`,
    apply: (doc) => ({ ...doc, traces: doc.traces.filter((t) => t.id !== trace.id) }),
    undo: (doc) => ({
      ...doc,
      traces: doc.traces.some((t) => t.id === trace.id) ? doc.traces : [...doc.traces, trace]
    })
  };
}

export function cmdDeleteVia(via: ShieldVia): ShieldCommand {
  return {
    label: `Delete Via ${via.netId}`,
    apply: (doc) => ({ ...doc, vias: doc.vias.filter((v) => v.id !== via.id) }),
    undo: (doc) => ({
      ...doc,
      vias: doc.vias.some((v) => v.id === via.id) ? doc.vias : [...doc.vias, via]
    })
  };
}

export function cmdUpsertCopperZone(
  prevZone: ShieldCopperZone | null,
  nextZone: ShieldCopperZone | null,
  label = 'Update Copper Pour'
): ShieldCommand {
  const targetId = nextZone?.id || prevZone?.id || '';
  // A changed zone keeps its place: of two with the same rank and size, the first one gets its copper first (#204)
  const put = (doc: ShieldDocument, zone: ShieldCopperZone | null): ShieldDocument => ({
    ...doc,
    zones: !zone
      ? doc.zones.filter((z) => z.id !== targetId)
      : doc.zones.some((z) => z.id === targetId)
        ? doc.zones.map((z) => (z.id === targetId ? zone : z))
        : [...doc.zones, zone]
  });
  return { label, apply: (doc) => put(doc, nextZone), undo: (doc) => put(doc, prevZone) };
}

/** 1-Click IPC-2221 / DRC width upgrade for all traces belonging to a specific net. */
export function cmdResizeNetTraces(
  netId: string,
  nextWidthUm: IntUm,
  docSnapshot: ShieldDocument
): ShieldCommand {
  const prevWidths = new Map<string, IntUm>();
  for (const tr of docSnapshot.traces) {
    if (tr.netId === netId && tr.widthUm < nextWidthUm) {
      prevWidths.set(tr.id, tr.widthUm);
    }
  }
  const prevNet = docSnapshot.nets.find((n) => n.id === netId);
  const prevOverride = prevNet?.traceWidthOverrideUm;

  return {
    label: `Widen ${netId} to ${(nextWidthUm / 1000).toFixed(2)} mm`,
    apply: (doc) => ({
      ...doc,
      nets: doc.nets.map((n) =>
        n.id === netId ? { ...n, traceWidthOverrideUm: Math.max(n.traceWidthOverrideUm ?? 0, nextWidthUm) } : n
      ),
      traces: doc.traces.map((t) => (prevWidths.has(t.id) ? { ...t, widthUm: nextWidthUm } : t))
    }),
    undo: (doc) => ({
      ...doc,
      nets: doc.nets.map((n) => {
        if (n.id !== netId) return n;
        if (prevOverride === undefined) {
          const { traceWidthOverrideUm: _drop, ...rest } = n;
          return rest;
        }
        return { ...n, traceWidthOverrideUm: prevOverride };
      }),
      traces: doc.traces.map((t) => {
        const prev = prevWidths.get(t.id);
        return prev !== undefined ? { ...t, widthUm: prev } : t;
      })
    })
  };
}

/** 1-Click DRC fix: widens all traces narrower than active design rules minimum width. */
export function cmdNormalizeTraceWidthsToRules(docSnapshot: ShieldDocument): ShieldCommand {
  const minW = docSnapshot.rules.minTraceWidthUm;
  const prevWidths = new Map<string, IntUm>();
  for (const tr of docSnapshot.traces) {
    if (tr.widthUm < minW) prevWidths.set(tr.id, tr.widthUm);
  }
  return {
    label: `Fix narrow traces (>= ${(minW / 1000).toFixed(2)} mm)`,
    apply: (doc) => ({
      ...doc,
      traces: doc.traces.map((t) => (prevWidths.has(t.id) ? { ...t, widthUm: minW } : t))
    }),
    undo: (doc) => ({
      ...doc,
      traces: doc.traces.map((t) => {
        const prev = prevWidths.get(t.id);
        return prev !== undefined ? { ...t, widthUm: prev } : t;
      })
    })
  };
}

/** 1-Click DRC fix: upgrades undersized vias to active Fab/CNC rules (drill, diameter, annular ring). */
export function cmdNormalizeViasToRules(docSnapshot: ShieldDocument): ShieldCommand {
  const r = docSnapshot.rules;
  const prevVias = new Map<string, { drillUm: IntUm; diameterUm: IntUm }>();
  const nextVias = new Map<string, { drillUm: IntUm; diameterUm: IntUm }>();

  for (const v of docSnapshot.vias) {
    const drill = Math.max(v.drillUm, r.minViaDrillUm);
    const diam = Math.max(v.diameterUm, r.minViaDiameterUm, drill + 2 * r.minAnnularRingUm);
    if (drill !== v.drillUm || diam !== v.diameterUm) {
      prevVias.set(v.id, { drillUm: v.drillUm, diameterUm: v.diameterUm });
      nextVias.set(v.id, { drillUm: drill, diameterUm: diam });
    }
  }

  return {
    label: `Fix undersized vias (${r.profileId})`,
    apply: (doc) => ({
      ...doc,
      vias: doc.vias.map((v) => {
        const nxt = nextVias.get(v.id);
        return nxt ? { ...v, ...nxt } : v;
      })
    }),
    undo: (doc) => ({
      ...doc,
      vias: doc.vias.map((v) => {
        const prev = prevVias.get(v.id);
        return prev ? { ...v, ...prev } : v;
      })
    })
  };
}

export function cmdUpsertGraphic(
  prevItem: ShieldGraphicItem | null,
  nextItem: ShieldGraphicItem | null,
  label = 'Update Silkscreen Graphic'
): ShieldCommand {
  const id = nextItem?.id || prevItem?.id || '';
  return {
    label,
    apply: (doc) => {
      const rest = doc.graphics.filter((g) => g.id !== id);
      return { ...doc, graphics: nextItem ? [...rest, nextItem] : rest };
    },
    undo: (doc) => {
      const rest = doc.graphics.filter((g) => g.id !== id);
      return { ...doc, graphics: prevItem ? [...rest, prevItem] : rest };
    }
  };
}
