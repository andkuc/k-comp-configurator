// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Routing Drafts, Via-Flip, Single-Net A* Assist, Copper Pour & Coach Quick-Fix Helpers for ShieldSessionStore
import type {
  BoardProfile,
  CopperLayerId,
  IntUm,
  ShieldCopperZone,
  ShieldDocument,
  ShieldTraceSegment,
  ShieldVia
} from '../../../types';
import {
  build45PolylineUm,
  cmdAddRoute,
  cmdFlipGroup,
  cmdNormalizeTraceWidthsToRules,
  cmdNormalizeViasToRules,
  cmdResizeNetTraces,
  cmdUpsertCopperZone,
  createDefaultGndZone,
  findGndBoardPour,
  createRuleVia,
  evaluateLiveRouteClearance,
  getDefaultTraceWidthForNet,
  polylineToTraceSegments,
  rerouteVia,
  routeAirwire,
  snapRouteTarget,
  type KneeMode,
  type LiveClearanceHit,
  type LiveClearanceResult,
  type PreflightCoachReport,
  type ResolvedPad,
  type ShieldCoachQuickFix,
  type ShieldCommand
} from '../../../core/shield';

import { equipAllBoardHolesAction } from './session-mounting';
import type { ShieldToolId } from './tool-registry';

/** One point set in the open draft: where the route stood before it, and the undo step it made. */
export interface RouteTrailPoint {
  readonly anchorXUm: IntUm;
  readonly anchorYUm: IntUm;
  readonly layer: CopperLayerId;
  readonly command: ShieldCommand | null;
}

export interface ActiveRouteDraft {
  netId: string;
  netLabel: string;
  anchorXUm: IntUm;
  anchorYUm: IntUm;
  cursorXUm: IntUm;
  cursorYUm: IntUm;
  layer: CopperLayerId;
  widthUm: IntUm;
  previewSegments: ReadonlyArray<ShieldTraceSegment>;
  clearance: LiveClearanceResult | null;
  /** Points set so far, for "remove last point" (#96). */
  trail?: ReadonlyArray<RouteTrailPoint>;
}

export interface AStarPreviewState {
  readonly airwireId: string;
  readonly netId: string;
  readonly netLabel: string;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  /** Places with less room than the rules ask for; empty for a good route (#179). */
  readonly tight: ReadonlyArray<LiveClearanceHit>;
}

export interface RouteSessionHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  preflight: PreflightCoachReport | null;
  cachedPads: ReadonlyArray<ResolvedPad>;
  gridUm: IntUm;
  activeLayer: CopperLayerId;
  kneeMode: KneeMode;
  routeWidthUm: IntUm | null;
  viaNetId: string | null;
  viaDrillUm: IntUm | null;
  viaDiameterUm: IntUm | null;
  toolMode: ShieldToolId;
  viewMode: '2d' | '3d' | 'section';
  routeDraft: ActiveRouteDraft | null;
  astarPreview: AStarPreviewState | null;
  statusMessage: string | null;
  readonly commands: { peekUndo(): ShieldCommand | null };
  execute(cmd: ShieldCommand): void;
  undo(): boolean;
}

/** Call right after the point's command ran, while `draft` still has the old anchor. */
function extendTrail(host: RouteSessionHost, draft: ActiveRouteDraft): ReadonlyArray<RouteTrailPoint> {
  const { anchorXUm, anchorYUm, layer } = draft;
  return [...(draft.trail ?? []), { anchorXUm, anchorYUm, layer, command: host.commands.peekUndo() }];
}

/** Takes back the last point of the open route, on the start point the whole draft (#96). */
export function removeLastRoutePoint(host: RouteSessionHost): boolean {
  const draft = host.routeDraft;
  if (!draft) return false;
  const trail = draft.trail ?? [];
  const last = trail[trail.length - 1];
  // Something else was changed or undone since: that step is not this route's to take back
  if (!last || last.command !== host.commands.peekUndo()) {
    host.routeDraft = null;
    return true;
  }
  host.undo();
  host.activeLayer = last.layer;
  host.routeDraft = {
    ...draft,
    anchorXUm: last.anchorXUm,
    anchorYUm: last.anchorYUm,
    cursorXUm: last.anchorXUm,
    cursorYUm: last.anchorYUm,
    layer: last.layer,
    previewSegments: [],
    clearance: null,
    trail: trail.slice(0, -1)
  };
  return true;
}

export function updateDraftCursor(host: RouteSessionHost, rawXUm: IntUm, rawYUm: IntUm, applySnap = true): void {
  if (!host.routeDraft || !host.doc || !host.board) return;
  const snap = applySnap
    ? snapRouteTarget(host.doc, rawXUm, rawYUm, host.gridUm, host.routeDraft.layer, host.routeDraft.netId, 1200, host.cachedPads)
    : { xUm: rawXUm, yUm: rawYUm };
  const pts = build45PolylineUm(host.routeDraft.anchorXUm, host.routeDraft.anchorYUm, snap.xUm, snap.yUm, host.kneeMode);
  const segs = polylineToTraceSegments(pts, host.routeDraft.netId, host.routeDraft.layer, host.routeDraft.widthUm, 'tr');
  const clearance = segs.length > 0
    ? evaluateLiveRouteClearance(host.doc, host.board, segs, host.routeDraft.netId, null, host.cachedPads)
    : null;
  host.routeDraft = {
    ...host.routeDraft,
    cursorXUm: snap.xUm,
    cursorYUm: snap.yUm,
    previewSegments: segs,
    clearance
  };
}

export function startOrAdvanceDraftRoute(host: RouteSessionHost, rawXUm: IntUm, rawYUm: IntUm): boolean {
  if (!host.doc || !host.board) return false;
  const snap = snapRouteTarget(
    host.doc,
    rawXUm,
    rawYUm,
    host.gridUm,
    host.activeLayer,
    host.routeDraft?.netId || null,
    1300,
    host.cachedPads
  );

  if (!host.routeDraft) {
    if (!snap.netId) {
      host.statusMessage = 'Click a pad, via, or trace with an assigned net to start routing.';
      return false;
    }
    const net = host.doc.nets.find((n) => n.id === snap.netId);
    host.routeDraft = {
      netId: snap.netId,
      netLabel: net?.label || snap.netId,
      anchorXUm: snap.xUm,
      anchorYUm: snap.yUm,
      cursorXUm: snap.xUm,
      cursorYUm: snap.yUm,
      layer: host.activeLayer,
      widthUm: host.routeWidthUm ?? getDefaultTraceWidthForNet(host.doc, snap.netId),
      previewSegments: [],
      clearance: null
    };
    host.statusMessage = null;
    return true;
  }

  updateDraftCursor(host, snap.xUm, snap.yUm, false);
  const segs = host.routeDraft.previewSegments;
  const assignJumperId =
    snap.snappedTo === 'pad' && snap.partRole === 'jumper' && snap.partId && !snap.netId ? snap.partId : null;
  const activeNetId = host.routeDraft.netId;
  const activeNetLabel = host.routeDraft.netLabel;

  if (segs.length > 0 && assignJumperId) {
    const prevPart = host.doc.parts.find((p) => p.id === assignJumperId);
    const prevPads = prevPart?.padNets || {};
    const addCmd = cmdAddRoute(segs, [], `Route ${activeNetLabel} -> Jumper`);
    host.execute({
      label: `Route ${activeNetLabel} -> Jumper`,
      apply: (d) => {
        const routed = addCmd.apply(d);
        return {
          ...routed,
          parts: routed.parts.map((p) =>
            p.id === assignJumperId ? { ...p, padNets: { '1': activeNetId, '2': activeNetId } } : p
          )
        };
      },
      undo: (d) => {
        const unrouted = addCmd.undo(d);
        return {
          ...unrouted,
          parts: unrouted.parts.map((p) => (p.id === assignJumperId ? { ...p, padNets: prevPads } : p))
        };
      }
    });
  } else if (segs.length > 0) {
    host.execute(cmdAddRoute(segs, [], `Route ${activeNetLabel}`));
  }

  const landed =
    (snap.snappedTo === 'pad' || snap.snappedTo === 'via') &&
    (snap.xUm !== host.routeDraft.anchorXUm || snap.yUm !== host.routeDraft.anchorYUm);
  if (landed) {
    host.routeDraft = null;
    return true;
  }

  host.routeDraft = {
    ...host.routeDraft,
    trail: segs.length > 0 ? extendTrail(host, host.routeDraft) : host.routeDraft.trail,
    anchorXUm: snap.xUm,
    anchorYUm: snap.yUm,
    cursorXUm: snap.xUm,
    cursorYUm: snap.yUm,
    previewSegments: [],
    clearance: null
  };
  return true;
}

function buildConfiguredVia(host: RouteSessionHost, netId: string, xUm: IntUm, yUm: IntUm): ShieldVia {
  const base = createRuleVia(host.doc!, netId, xUm, yUm);
  const drillUm = host.viaDrillUm !== null ? Math.max(150, Math.round(host.viaDrillUm)) : base.drillUm;
  const diameterUm =
    host.viaDiameterUm !== null
      ? Math.max(drillUm + 150, Math.round(host.viaDiameterUm))
      : Math.max(base.diameterUm, drillUm + 2 * host.doc!.rules.minAnnularRingUm);
  return { ...base, drillUm, diameterUm };
}

export function performViaAndLayerFlip(host: RouteSessionHost, rawXUm?: IntUm, rawYUm?: IntUm): boolean {
  if (!host.doc) return false;
  if (host.routeDraft) {
    const vx = host.routeDraft.cursorXUm;
    const vy = host.routeDraft.cursorYUm;
    const via = buildConfiguredVia(host, host.routeDraft.netId, vx, vy);
    host.execute(cmdAddRoute(host.routeDraft.previewSegments, [via], `Via + Layer Flip (${host.routeDraft.netLabel})`));
    host.activeLayer = host.routeDraft.layer === 'F.Cu' ? 'B.Cu' : 'F.Cu';
    host.routeDraft = {
      ...host.routeDraft,
      trail: extendTrail(host, host.routeDraft),
      anchorXUm: vx,
      anchorYUm: vy,
      cursorXUm: vx,
      cursorYUm: vy,
      layer: host.activeLayer,
      previewSegments: [],
      clearance: null
    };
    return true;
  }
  if (rawXUm !== undefined && rawYUm !== undefined && host.toolMode === 'via') {
    const snap = snapRouteTarget(host.doc, rawXUm, rawYUm, host.gridUm, host.activeLayer, null, 1200, host.cachedPads);
    const netId = host.viaNetId || snap.netId || 'NET_GND';
    const via = buildConfiguredVia(host, netId, snap.xUm, snap.yUm);
    host.execute(cmdAddRoute([], [via], `Place Via (${netId})`));
  }
  host.activeLayer = host.activeLayer === 'F.Cu' ? 'B.Cu' : 'F.Cu';
  return true;
}

/** What the status line adds when the assist found no route with enough room: the tightest place (#179). */
function tightNote(tight: ReadonlyArray<LiveClearanceHit>): string {
  if (tight.length === 0) return '';
  const lack = (h: LiveClearanceHit): number => h.requiredUm - h.actualUm;
  return ` Too little room: ${tight.reduce((worst, h) => (lack(h) > lack(worst) ? h : worst)).reason}.`;
}

export function runAStarAssistAction(host: RouteSessionHost, airwireId?: string): boolean {
  if (!host.doc || !host.board || !host.preflight) return false;
  const airwires = host.preflight.connectivity.airwires;
  if (airwires.length === 0) {
    host.statusMessage = 'All nets are already routed.';
    return false;
  }
  const target = airwireId
    ? airwires.find((a) => a.id === airwireId) || airwires[0]
    : [...airwires].sort((a, b) => a.lengthUm - b.lengthUm)[0];

  const res = routeAirwire(host.doc, host.board, target, host.preflight.pours.islands, host.activeLayer);
  if (!res.ok) {
    host.statusMessage = `A* Assist could not route ${target.netLabel}: ${res.reason || 'blocked'}`;
    host.astarPreview = null;
    return false;
  }
  host.astarPreview = {
    airwireId: target.id,
    netId: target.netId,
    netLabel: target.netLabel,
    traces: res.traces,
    vias: res.vias,
    tight: res.tight
  };
  host.statusMessage = `A* proposed ${res.traces.length} seg + ${res.vias.length} via for ${target.netLabel}.${tightNote(res.tight)}`;
  return true;
}

/** Quick fix of the coach: routes one airwire at once, without a preview to accept. */
function connectAirwire(host: RouteSessionHost, airwireId: string, label: string): void {
  const airwire = host.preflight?.connectivity.airwires.find((a) => a.id === airwireId);
  if (!airwire || !host.preflight || !host.doc || !host.board) return;
  const res = routeAirwire(host.doc, host.board, airwire, host.preflight.pours.islands, host.activeLayer);
  if (!res.ok) {
    host.statusMessage = `A* Assist could not route ${airwire.netLabel}: ${res.reason || 'blocked'}`;
    return;
  }
  host.statusMessage = res.clear ? null : `A* connected ${airwire.netLabel}.${tightNote(res.tight)}`;
  host.execute(cmdAddRoute(res.traces, res.vias, `${label} (${airwire.netLabel})`));
}

/** Quick fix of the coach: connects a net another way than through a via that has no room (#189). */
function leadAroundVia(host: RouteSessionHost, viaId: string, label: string): void {
  if (!host.doc || !host.board || !host.preflight) return;
  const netId = host.doc.vias.find((v) => v.id === viaId)?.netId;
  const netLabel = host.doc.nets.find((n) => n.id === netId)?.label ?? netId;
  const res = rerouteVia(host.doc, host.board, viaId, host.preflight, label);
  if (!res) {
    host.statusMessage = `A* Assist found no other way for ${netLabel} without a new fault. Move the part, or lead the net by hand.`;
    return;
  }
  host.execute(res.command);
  host.statusMessage = res.hasNewRoute ? `${netLabel} now goes another way.` : `Via removed: ${netLabel} is connected without it.`;
}

export function toggleGndPourAction(host: RouteSessionHost, layer: CopperLayerId): void {
  if (!host.doc) return;
  const existing = findGndBoardPour(host.doc, layer);
  if (existing) {
    host.execute(cmdUpsertCopperZone(existing, null, `Remove ${layer} GND Pour`));
  } else {
    host.execute(cmdUpsertCopperZone(null, createDefaultGndZone(host.doc, layer), `Add ${layer} GND Pour`));
  }
}

export function updateGndPourOptionAction(
  host: RouteSessionHost,
  layer: CopperLayerId,
  patch: Partial<Pick<ShieldCopperZone, 'thermalRelief' | 'removeDeadCopper'>>
): void {
  if (!host.doc) return;
  const existing = findGndBoardPour(host.doc, layer) ?? host.doc.zones.find((z) => z.netId === 'NET_GND' && z.layer === layer);
  if (existing) {
    host.execute(cmdUpsertCopperZone(existing, { ...existing, ...patch }, `Update ${layer} GND Pour`));
  }
}

export function applyCoachQuickFixAction(host: RouteSessionHost, fix: ShieldCoachQuickFix): void {
  if (!host.doc) return;
  if (fix.kind === 'widen-net') {
    host.execute(cmdResizeNetTraces(fix.netId, fix.targetWidthUm, host.doc));
  } else if (fix.kind === 'normalize-traces') {
    host.execute(cmdNormalizeTraceWidthsToRules(host.doc));
  } else if (fix.kind === 'normalize-vias') {
    host.execute(cmdNormalizeViasToRules(host.doc));
  } else if (fix.kind === 'enable-gnd-pour') {
    if (!findGndBoardPour(host.doc, fix.layer)) {
      toggleGndPourAction(host, fix.layer);
    }
  } else if (fix.kind === 'sync-pour-rules') {
    const prev = host.doc.zones.find((z) => z.id === fix.zoneId);
    if (prev) {
      const synced = createDefaultGndZone(host.doc, prev.layer);
      host.execute(
        cmdUpsertCopperZone(
          prev,
          {
            ...prev,
            clearanceUm: synced.clearanceUm,
            thermalSpokeWidthUm: synced.thermalSpokeWidthUm,
            thermalGapUm: synced.thermalGapUm
          },
          `Sync ${prev.layer} Pour Rules`
        )
      );
    }
  } else if (fix.kind === 'raise-zone') {
    const prev = host.doc.zones.find((z) => z.id === fix.zoneId);
    if (prev) host.execute(cmdUpsertCopperZone(prev, { ...prev, priority: fix.priority }, fix.label));
  } else if (fix.kind === 'set-zone-clearance') {
    const prev = host.doc.zones.find((z) => z.id === fix.zoneId);
    if (prev) host.execute(cmdUpsertCopperZone(prev, { ...prev, clearanceUm: fix.clearanceUm }, fix.label));
  } else if (fix.kind === 'route-airwire') {
    connectAirwire(host, fix.airwireId, fix.label);
  } else if (fix.kind === 'equip-standoffs') {
    equipAllBoardHolesAction(host);
  } else if (fix.kind === 'reroute-via') {
    leadAroundVia(host, fix.viaId, fix.label);
  } else if (fix.kind === 'swap-trace-layers') {
    host.execute({ ...cmdFlipGroup({ partIds: [], traceIds: fix.traceIds, viaIds: [] }), label: fix.label });
  }
}
