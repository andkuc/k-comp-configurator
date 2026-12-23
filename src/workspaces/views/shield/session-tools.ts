// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// v1b Tool Actions: Ripup (Segment/Path/Net/Pour), Group Edit, Bi-Directional Name/Value Circuit Sync & Direct Coords
import type { IntUm, PlacedShieldPart, ShieldDocument } from '../../../types';
import { updateDiscretePartMeta } from '../../../core/circuit';
import {
  EMPTY_GROUP_SELECTION,
  cmdDeleteGroup,
  cmdFlipGroup,
  cmdMoveGroup,
  cmdMovePart,
  cmdRepourAllZones,
  cmdRipupCopper,
  cmdRotateGroup,
  cmdSetZonePoured,
  cmdUpdatePartProps,
  findConnectedTracePathIds,
  hitTestZoneBoundary,
  isGroupSelectionEmpty,
  selectGroupInRect,
  type ResolvedPad,
  type ShieldCommand,
  type ShieldGroupSelection
} from '../../../core/shield';
import { state } from '../../../core/state';

export type ShieldRipupMode = 'segment' | 'path' | 'net' | 'pour';

export type ShieldCopperHit =
  | { kind: 'via'; via: ShieldDocument['vias'][number] }
  | { kind: 'trace'; trace: ShieldDocument['traces'][number] };

export interface ShieldToolActionHost {
  doc: ShieldDocument | null;
  cachedPads: ReadonlyArray<ResolvedPad>;
  gridUm: IntUm;
  selectedPartId: string | null;
  selectedTraceId: string | null;
  selectedViaId: string | null;
  groupSelection: ShieldGroupSelection;
  ripupMode: ShieldRipupMode;
  statusMessage: string | null;
  hitTestCopper(xUm: IntUm, yUm: IntUm): ShieldCopperHit | null;
  execute(cmd: ShieldCommand): void;
}

/**
 * Bi-directional Name / Value update: writes back to `state.circuit` when the Shield part
 * originates from a Discrete Circuit part, keeping Undo/Redo 100% symmetric across both docs.
 */
export function updatePartMetaBidirectionalAction(
  host: ShieldToolActionHost,
  partId: string,
  patch: { readonly refDes?: string; readonly valueLabel?: string }
): boolean {
  const part = host.doc?.parts.find((p) => p.id === partId);
  if (!part) return false;

  const nextRef = patch.refDes !== undefined ? patch.refDes.trim() : undefined;
  const nextVal = patch.valueLabel !== undefined ? patch.valueLabel.trim() : undefined;

  // Base-board headers keep their locked refDes; unlocked & synced parts allow renaming
  const safeRef = part.locked ? undefined : (nextRef && nextRef.length > 0 ? nextRef : undefined);
  const safeVal = part.locked ? undefined : nextVal;
  if (safeRef === undefined && safeVal === undefined) return false;
  if ((safeRef === undefined || safeRef === part.refDes) && (safeVal === undefined || safeVal === part.valueLabel)) {
    return false;
  }

  const prevMeta = { refDes: part.refDes, valueLabel: part.valueLabel };
  const nextMeta = {
    ...(safeRef !== undefined ? { refDes: safeRef } : {}),
    ...(safeVal !== undefined ? { valueLabel: safeVal } : {})
  };
  const baseCmd = cmdUpdatePartProps(part.id, prevMeta, nextMeta);
  const circuitPartId = part.sourceCircuitPartId;

  if (!circuitPartId) {
    host.execute(baseCmd);
    return true;
  }

  host.execute({
    label: baseCmd.label,
    apply: (doc) => {
      if (state.circuit) {
        state.circuit = updateDiscretePartMeta(state.circuit, circuitPartId, nextMeta);
      }
      return baseCmd.apply(doc);
    },
    undo: (doc) => {
      if (state.circuit) {
        state.circuit = updateDiscretePartMeta(state.circuit, circuitPartId, prevMeta);
      }
      return baseCmd.undo(doc);
    }
  });
  return true;
}

export function setPartCoordsAction(
  host: ShieldToolActionHost,
  partId: string,
  nextXUm: IntUm,
  nextYUm: IntUm
): boolean {
  const part = host.doc?.parts.find((p) => p.id === partId);
  if (!part || part.locked) return false;
  const rx = Math.round(nextXUm);
  const ry = Math.round(nextYUm);
  if (rx === part.xUm && ry === part.yUm) return false;
  host.execute(cmdMovePart(part.id, part.xUm, part.yUm, rx, ry));
  return true;
}

export function ripupAtPointAction(
  host: ShieldToolActionHost,
  xUm: IntUm,
  yUm: IntUm,
  overrideMode?: ShieldRipupMode
): boolean {
  if (!host.doc) return false;
  const mode = overrideMode || host.ripupMode;

  if (mode === 'pour') {
    const zone = hitTestZoneBoundary(host.doc, xUm, yUm, 2200) || host.doc.zones.find((z) => z.poured !== false) || null;
    if (!zone || zone.poured === false) return false;
    host.execute(cmdSetZonePoured(zone.id, true, false));
    host.statusMessage = `Unpoured ${zone.layer} (${zone.netId.replace(/^NET_/, '')})`;
    return true;
  }

  const hit = host.hitTestCopper(xUm, yUm);
  if (!hit) {
    // Clicking directly on a copper pour polygon edge also unpours cleanly (Eagle behavior)
    const zone = hitTestZoneBoundary(host.doc, xUm, yUm, 950);
    if (zone && zone.poured !== false) {
      host.execute(cmdSetZonePoured(zone.id, true, false));
      host.statusMessage = `Unpoured ${zone.layer} (${zone.netId.replace(/^NET_/, '')})`;
      return true;
    }
    return false;
  }
  return ripupHitAction(host, hit, mode);
}

/** Rips up one trace or via: alone, with its path, or with its whole net. */
export function ripupHitAction(host: ShieldToolActionHost, hit: ShieldCopperHit, mode: ShieldRipupMode): boolean {
  if (!host.doc) return false;
  if (hit.kind === 'via') {
    if (mode === 'net') {
      const netTraces = host.doc.traces.filter((t) => t.netId === hit.via.netId);
      const netVias = host.doc.vias.filter((v) => v.netId === hit.via.netId);
      host.execute(cmdRipupCopper(netTraces, netVias, `Ripup Net ${hit.via.netId}`));
      host.statusMessage = `Ripup net ${hit.via.netId.replace(/^NET_/, '')} (${netTraces.length} seg, ${netVias.length} via)`;
      return true;
    }
    host.execute(cmdRipupCopper([], [hit.via], `Ripup Via ${hit.via.netId}`));
    return true;
  }

  const tr = hit.trace;
  if (mode === 'net') {
    const netTraces = host.doc.traces.filter((t) => t.netId === tr.netId);
    const netVias = host.doc.vias.filter((v) => v.netId === tr.netId);
    host.execute(cmdRipupCopper(netTraces, netVias, `Ripup Net ${tr.netId}`));
    host.statusMessage = `Ripup net ${tr.netId.replace(/^NET_/, '')} (${netTraces.length} seg, ${netVias.length} via)`;
    return true;
  }
  if (mode === 'path') {
    const pathIds = new Set(findConnectedTracePathIds(host.doc, tr.id, host.cachedPads));
    const traces = host.doc.traces.filter((t) => pathIds.has(t.id));
    host.execute(cmdRipupCopper(traces, [], `Ripup Path ${tr.netId} (${traces.length})`));
    host.statusMessage = `Ripup path (${traces.length} seg)`;
    return true;
  }
  host.execute(cmdRipupCopper([tr], [], `Ripup Segment ${tr.netId}`));
  return true;
}

export function ripupAllAction(host: ShieldToolActionHost): boolean {
  if (!host.doc) return false;
  if (host.doc.traces.length === 0 && host.doc.vias.length === 0) return false;
  const traces = [...host.doc.traces];
  const vias = [...host.doc.vias];
  host.execute(cmdRipupCopper(traces, vias, `Ripup All (${traces.length} seg, ${vias.length} via)`));
  host.statusMessage = `Ripup all: ${traces.length} seg, ${vias.length} via`;
  return true;
}

export function repourAllZonesAction(host: ShieldToolActionHost): boolean {
  if (!host.doc || !host.doc.zones.some((z) => z.poured === false)) return false;
  host.execute(cmdRepourAllZones(host.doc));
  host.statusMessage = 'Re-poured copper zones';
  return true;
}

export function selectGroupRectAction(
  host: ShieldToolActionHost,
  x1Um: IntUm,
  y1Um: IntUm,
  x2Um: IntUm,
  y2Um: IntUm,
  toggle = false
): ShieldGroupSelection {
  if (!host.doc) return EMPTY_GROUP_SELECTION;
  host.groupSelection = selectGroupInRect(
    host.doc,
    x1Um,
    y1Um,
    x2Um,
    y2Um,
    host.groupSelection,
    toggle ? 'toggle' : 'replace'
  );
  host.selectedPartId = host.groupSelection.partIds.length === 1 ? host.groupSelection.partIds[0] : null;
  host.selectedTraceId = null;
  host.selectedViaId = null;
  return host.groupSelection;
}

export function moveGroupAction(host: ShieldToolActionHost, dxUm: IntUm, dyUm: IntUm): boolean {
  if (!host.doc || isGroupSelectionEmpty(host.groupSelection) || (dxUm === 0 && dyUm === 0)) return false;
  host.execute(cmdMoveGroup(host.groupSelection, dxUm, dyUm));
  return true;
}

export function rotateGroupAction(host: ShieldToolActionHost, deltaDeg: number): boolean {
  if (!host.doc || host.groupSelection.partIds.length === 0) return false;
  host.execute(cmdRotateGroup(host.doc, host.groupSelection, deltaDeg, host.gridUm));
  return true;
}

export function flipGroupAction(host: ShieldToolActionHost): boolean {
  if (!host.doc || (host.groupSelection.partIds.length === 0 && host.groupSelection.traceIds.length === 0)) {
    return false;
  }
  host.execute(cmdFlipGroup(host.groupSelection));
  return true;
}

export function deleteGroupAction(host: ShieldToolActionHost): boolean {
  if (!host.doc || isGroupSelectionEmpty(host.groupSelection)) return false;
  host.execute(cmdDeleteGroup(host.doc, host.groupSelection));
  host.groupSelection = EMPTY_GROUP_SELECTION;
  host.selectedPartId = null;
  return true;
}

export function ripupGroupCopperAction(host: ShieldToolActionHost): boolean {
  if (!host.doc) return false;
  const tSet = new Set(host.groupSelection.traceIds);
  const vSet = new Set(host.groupSelection.viaIds);
  const traces = host.doc.traces.filter((t) => tSet.has(t.id));
  const vias = host.doc.vias.filter((v) => vSet.has(v.id));
  if (traces.length === 0 && vias.length === 0) return false;
  host.execute(cmdRipupCopper(traces, vias, `Ripup Group (${traces.length} seg, ${vias.length} via)`));
  host.groupSelection = { ...host.groupSelection, traceIds: [], viaIds: [] };
  return true;
}

export function isPartInGroup(sel: ShieldGroupSelection, part: PlacedShieldPart): boolean {
  return sel.partIds.includes(part.id);
}
