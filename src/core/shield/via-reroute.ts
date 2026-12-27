// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Leads a Net Around Instead of Through a Via That Has No Room, in One Step That Can Be Undone (#189, 100% DOM-Free)
import type { BoardProfile, ShieldDocument, ShieldTraceSegment, ShieldVia } from '../../types';
import { cmdRipupCopper, findConnectedTracePathIds } from './commands-edit';
import { cmdAddRoute } from './commands-routing';
import type { ShieldCommand } from './commands';
import { computeShieldCopperPours } from './copper-pour';
import { runShieldPreflightCheck, type PreflightCoachReport } from './preflight-coach';
import { routeAirwire } from './routing/astar-assist';
import { computeShieldConnectivity } from './routing/connectivity';
import { distPointsUm, resolveAllPads } from './routing/geom';

/** Ends of traces that are closer than this to the via lead to it. */
const SAME_PLACE_UM = 80;
/** A via joins a few pieces of copper; more routes than this are not one repair. */
const MAX_ROUTES = 6;

export interface ViaReroute {
  readonly command: ShieldCommand;
  /** False when the net is connected without the via, so that it is only taken off. */
  readonly hasNewRoute: boolean;
}

/**
 * The via and the traces that lead to it, each up to the next pad, via or branch. A next via that would change to a side
 * without copper goes along, because it would be a wire for nothing; with a pour of the net it stays.
 */
function collectCopperOfVia(doc: ShieldDocument, via: ShieldVia): { traces: ShieldTraceSegment[]; vias: ShieldVia[] } {
  const pads = resolveAllPads(doc);
  const own = doc.traces.filter((t) => t.netId === via.netId);
  const tracesAt = (v: ShieldVia): ShieldTraceSegment[] =>
    own.filter((t) => distPointsUm(t.x1Um, t.y1Um, v.xUm, v.yUm) <= SAME_PLACE_UM || distPointsUm(t.x2Um, t.y2Um, v.xUm, v.yUm) <= SAME_PLACE_UM);
  const hasPour = doc.zones.some((z) => z.netId === via.netId);
  const traceIds = new Set<string>();
  const vias = [via];
  for (const v of vias) {
    const gone = tracesAt(v).flatMap((t) => findConnectedTracePathIds(doc, t.id, pads));
    for (const id of gone) traceIds.add(id);
    if (hasPour) break;
    for (const next of doc.vias) {
      if (next.netId !== via.netId || vias.includes(next)) continue;
      const lost = tracesAt(next).filter((t) => traceIds.has(t.id));
      const layers = new Set(tracesAt(next).filter((t) => !traceIds.has(t.id)).map((t) => t.layer));
      if (lost.length > 0 && layers.size < 2) vias.push(next);
    }
  }
  return { traces: own.filter((t) => traceIds.has(t.id)), vias };
}

/** Connects again what the via held together; null when there is no route with enough room. */
function connectAnew(doc: ShieldDocument, board: BoardProfile, netId: string, openBefore: number): ShieldDocument | null {
  let now = doc;
  for (let i = 0; i <= MAX_ROUTES; i++) {
    const { islands } = computeShieldCopperPours(now, board);
    const open = computeShieldConnectivity(now, islands).airwires.filter((a) => a.netId === netId);
    if (open.length <= openBefore) return now;
    const res = routeAirwire(now, board, open.reduce((a, b) => (b.lengthUm < a.lengthUm ? b : a)), islands);
    if (!res.ok || !res.clear) return null;
    now = { ...now, traces: [...now.traces, ...res.traces], vias: [...now.vias, ...res.vias] };
  }
  return null;
}

/** New copper can cut a pour in two or come close to something, so the whole board has to be as good as before. */
function isWorse(after: PreflightCoachReport, before: PreflightCoachReport): boolean {
  const countOf = ({ issues }: PreflightCoachReport, code: string): number => issues.filter((i) => i.severity === 'error' && i.code === code).length;
  const roomless = ({ issues }: PreflightCoachReport): number => issues.filter((i) => i.code === 'DRC_VIA_NO_ROOM').length;
  return (
    after.connectivity.totalAirwires > before.connectivity.totalAirwires ||
    roomless(after) >= roomless(before) ||
    after.issues.some((i) => i.severity === 'error' && countOf(after, i.code) > countOf(before, i.code))
  );
}

/**
 * Takes a via and the traces that lead to it off the board and lets the routing assist connect the net again. Null when that
 * does not work without a new fault elsewhere. `before` is the report of the coach for the same document.
 */
export function rerouteVia(doc: ShieldDocument, board: BoardProfile, viaId: string, before: PreflightCoachReport, label: string): ViaReroute | null {
  const via = doc.vias.find((v) => v.id === viaId);
  if (!via) return null;
  const old = collectCopperOfVia(doc, via);
  const ripup = cmdRipupCopper(old.traces, old.vias);
  const bare = ripup.apply(doc);
  const openBefore = before.connectivity.airwires.filter((a) => a.netId === via.netId).length;

  const after = connectAnew(bare, board, via.netId, openBefore);
  if (!after || isWorse(runShieldPreflightCheck(after, board), before)) return null;
  const traces = after.traces.slice(bare.traces.length);
  const add = cmdAddRoute(traces, after.vias.slice(bare.vias.length));
  return { hasNewRoute: traces.length > 0, command: { label, apply: (d) => add.apply(ripup.apply(d)), undo: (d) => ripup.undo(add.undo(d)) } };
}
