// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mounting Holes, Jumpers & Standoff Editing Actions for ShieldSessionStore
import type {
  BoardProfile,
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  ShieldDocument,
  ShieldStandoffParams
} from '../../../types';
import {
  buildCustomMountingHoleFootprintId,
  buildJumperFootprintId,
  buildMountingHoleFootprintId,
  buildStandoffFootprintId,
  clampCustomHoleDiameterMm,
  formatStandoffLabel,
  getFootprintDef,
  inferThreadFromDrillMm,
  makeDefaultStandoffParams,
  normalizeStandoffParams,
  parseJumperPitchMm,
  type ShieldCommand
} from '../../../core/shield';

export interface ShieldMountingHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  execute(cmd: ShieldCommand): void;
}

function getBoardStackHeightMm(board: BoardProfile | null, doc: ShieldDocument | null): number {
  const mech = board?.mechanical;
  const isTopShield = (doc?.outline.topology ?? 'top-shield') === 'top-shield';
  return mech?.headers[0]?.matingStackHeightMm ?? (isTopShield ? 11 : 8.5);
}

export function changeMountingHoleThreadAction(
  host: ShieldMountingHost,
  partId: string,
  thread: MetricThreadSize
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.locked || part.role !== 'mounting-hole') return;
  const nextFpId = buildMountingHoleFootprintId(thread);
  getFootprintDef(nextFpId);
  const prev = part;
  const next: PlacedShieldPart = { ...part, footprintId: nextFpId, valueLabel: thread };
  host.execute({
    label: `Change Hole ${part.refDes} -> ${thread}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function changeMountingHoleDiameterAction(
  host: ShieldMountingHost,
  partId: string,
  rawDrillMm: number
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.locked || part.role !== 'mounting-hole') return;
  const drillMm = clampCustomHoleDiameterMm(rawDrillMm);
  const nextFpId = buildCustomMountingHoleFootprintId(drillMm);
  if (nextFpId === part.footprintId) return; // the same diameter is no step (#146)
  const fp = getFootprintDef(nextFpId);
  const prev = part;
  const next: PlacedShieldPart = {
    ...part,
    footprintId: nextFpId,
    valueLabel: fp?.electrical.defaultValueLabel || `Ø${drillMm.toFixed(1)} mm`
  };
  host.execute({
    label: `Change Hole ${part.refDes} -> Ø${drillMm.toFixed(1)} mm`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function updateJumperAction(
  host: ShieldMountingHost,
  partId: string,
  opts: { pitchMm?: number; netId?: string | null }
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.role !== 'jumper') return;
  const curPitch = parseJumperPitchMm(part.footprintId) ?? 10.16;
  const nextPitch = opts.pitchMm ?? curPitch;
  const nextFpId = buildJumperFootprintId(nextPitch);
  const fp = getFootprintDef(nextFpId);
  const nextPadNets: Readonly<Record<string, string>> =
    opts.netId === undefined
      ? part.padNets
      : opts.netId
        ? { '1': opts.netId, '2': opts.netId }
        : {};
  const prev = part;
  const next: PlacedShieldPart = {
    ...part,
    footprintId: nextFpId,
    valueLabel: fp?.electrical.defaultValueLabel || `0 Ω (RM ${nextPitch})`,
    padNets: nextPadNets
  };
  host.execute({
    label: `Update Jumper ${part.refDes}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function equipHoleWithStandoffAction(host: ShieldMountingHost, partId: string): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || (part.role !== 'mounting-hole' && part.role !== 'standoff')) return;
  const fp = getFootprintDef(part.footprintId);
  const thread = inferThreadFromDrillMm((fp?.pads[0]?.drillUm ?? 3200) / 1000);
  const stackMm = getBoardStackHeightMm(host.board, host.doc);
  const standoff = makeDefaultStandoffParams(stackMm, thread);
  const side: MountingSide = host.doc.outline.topology === 'top-shield' ? 'bottom' : 'top';
  const nextFpId = part.locked ? part.footprintId : buildStandoffFootprintId(standoff);
  getFootprintDef(nextFpId);
  const prev = part;
  const next: PlacedShieldPart = {
    ...part,
    footprintId: nextFpId,
    role: part.locked ? 'mounting-hole' : 'standoff',
    side,
    valueLabel: formatStandoffLabel(standoff),
    standoff
  };
  host.execute({
    label: `Equip Standoff ${part.refDes}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function removeStandoffFromHoleAction(host: ShieldMountingHost, partId: string): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || !part.locked || !part.standoff) return;
  const fp = getFootprintDef(part.footprintId);
  const thread = inferThreadFromDrillMm((fp?.pads[0]?.drillUm ?? 3200) / 1000);
  const prev = part;
  const { standoff: _removed, ...rest } = part;
  const next: PlacedShieldPart = { ...rest, side: 'top', valueLabel: thread };
  host.execute({
    label: `Remove Standoff ${part.refDes}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function updateStandoffAction(
  host: ShieldMountingHost,
  partId: string,
  patch: Partial<ShieldStandoffParams>,
  nextSide?: MountingSide
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || !part.standoff) return;
  const curSpec = normalizeStandoffParams(part.standoff);
  const nextSpec = normalizeStandoffParams({ ...part.standoff, ...patch });
  const side = nextSide ?? part.side;
  if (side === part.side && JSON.stringify(nextSpec) === JSON.stringify(curSpec)) return; // no change is no step (#146)
  const nextFpId = part.locked ? part.footprintId : buildStandoffFootprintId(nextSpec);
  getFootprintDef(nextFpId);
  const prev = part;
  const next: PlacedShieldPart = {
    ...part,
    footprintId: nextFpId,
    side,
    valueLabel: formatStandoffLabel(nextSpec),
    standoff: nextSpec
  };
  host.execute({
    label: `Update Standoff ${part.refDes}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function equipAllBoardHolesAction(host: ShieldMountingHost): void {
  if (!host.doc) return;
  const boardHoles = host.doc.parts.filter((p) => p.role === 'mounting-hole' && p.locked);
  if (boardHoles.length === 0) return;
  const stackMm = getBoardStackHeightMm(host.board, host.doc);
  const side: MountingSide = host.doc.outline.topology === 'top-shield' ? 'bottom' : 'top';
  const prevDoc = host.doc;
  const nextDoc: ShieldDocument = {
    ...host.doc,
    parts: host.doc.parts.map((p) => {
      if (p.role !== 'mounting-hole' || !p.locked) return p;
      const fp = getFootprintDef(p.footprintId);
      const thread = inferThreadFromDrillMm((fp?.pads[0]?.drillUm ?? 3200) / 1000);
      const standoff = p.standoff ? normalizeStandoffParams(p.standoff) : makeDefaultStandoffParams(stackMm, thread);
      return { ...p, side, valueLabel: formatStandoffLabel(standoff), standoff };
    })
  };
  host.execute({
    label: `Equip All Board Holes (${boardHoles.length}×)`,
    apply: () => nextDoc,
    undo: () => prevDoc
  });
}
