// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Package Switching, Module Mount-Mode Switching & Silkscreen Graphic Helpers for ShieldSessionStore
import type {
  BoardProfile,
  IntUm,
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  ShieldDocument,
  ShieldModuleMountMode,
  ShieldOutlineRectUm,
  ShieldStandoffParams
} from '../../../types';
import { CATALOG } from '../../../catalog';
import {
  getDiscretePartDef,
  mapLogicalPinsToFootprintPads,
  setPartPreferredPackage,
  syncHardwareAndCircuitToShield
} from '../../../core/circuit';
import {
  buildCustomMountingHoleFootprintId,
  buildJumperFootprintId,
  buildMountingHoleFootprintId,
  buildStandoffFootprintId,
  clampCustomHoleDiameterMm,
  cmdPlacePart,
  cmdUpsertGraphic,
  computeCompactOutlineRectUm,
  computeFullBoardOutlineRectUm,
  createPlacedPart,
  formatStandoffLabel,
  getEditableBaseRectUm,
  getFootprintDef,
  getOutlineBoundsUm,
  inferThreadFromDrillMm,
  makeDefaultStandoffParams,
  mmToUm,
  normalizeStandoffParams,
  parseJumperPitchMm,
  parseStandoffFootprintId,
  rebuildShieldOutlineFromRect,
  snapUm,
  transformLocalToWorldUm,
  type ShieldCommand
} from '../../../core/shield';
import { state } from '../../../core/state';

export interface ShieldActionHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  execute(cmd: ShieldCommand): void;
}

export function toggleSilkscreenQrAction(host: ShieldActionHost, text: string): void {
  if (!host.doc) return;
  const existing = host.doc.graphics.find((g) => g.kind === 'qr-project') || null;
  if (existing) {
    host.execute(cmdUpsertGraphic(existing, null, 'Remove Silkscreen QR'));
    return;
  }
  const ob = getOutlineBoundsUm(host.doc.outline.polygon);
  const sizeUm = 9000;
  host.execute(
    cmdUpsertGraphic(
      null,
      {
        id: 'qr_project_1',
        layer: 'F.SilkS',
        kind: 'qr-project',
        xUm: Math.max(ob.minX + 2000, ob.maxX - sizeUm - 2500),
        yUm: ob.minY + 2500,
        sizeUm,
        text: text.slice(0, 120)
      },
      'Add Silkscreen QR'
    )
  );
}

export function addSilkscreenTextAction(host: ShieldActionHost, labelText: string): void {
  if (!host.doc || !labelText.trim()) return;
  const ob = getOutlineBoundsUm(host.doc.outline.polygon);
  const clean = labelText.trim().slice(0, 32);
  const existing = host.doc.graphics.find((g) => g.kind === 'text' && g.id === 'silk_title_1') || null;
  host.execute(
    cmdUpsertGraphic(
      existing,
      {
        id: 'silk_title_1',
        layer: 'F.SilkS',
        kind: 'text',
        xUm: Math.round((ob.minX + ob.maxX) / 2),
        yUm: ob.minY + 4500,
        heightUm: 1500,
        strokeWidthUm: 220,
        text: clean
      },
      'Update Silkscreen Label'
    )
  );
}

export function changePartPackageAction(
  host: ShieldActionHost,
  partId: string,
  nextFootprintId: string
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.footprintId === nextFootprintId) return;

  const circuitPart = part.sourceCircuitPartId
    ? state.circuit?.parts.find((cp) => cp.id === part.sourceCircuitPartId)
    : undefined;
  const partDef = part.partDefId ? getDiscretePartDef(part.partDefId, state.circuit?.customParts) : undefined;
  const nextPadNets = circuitPart
    ? mapLogicalPinsToFootprintPads(partDef, nextFootprintId, circuitPart.pinNets)
    : part.padNets;

  const prevFp = part.footprintId;
  const prevPads = part.padNets;
  host.execute({
    label: `Change Package ${part.refDes} -> ${nextFootprintId}`,
    apply: (d) => ({
      ...d,
      parts: d.parts.map((p) => (p.id === partId ? { ...p, footprintId: nextFootprintId, padNets: nextPadNets } : p))
    }),
    undo: (d) => ({
      ...d,
      parts: d.parts.map((p) => (p.id === partId ? { ...p, footprintId: prevFp, padNets: prevPads } : p))
    })
  });

  if (state.circuit && part.sourceCircuitPartId) {
    state.circuit = setPartPreferredPackage(state.circuit, part.sourceCircuitPartId, nextFootprintId);
  }
}

export function changeModuleBridgeModeAction(
  host: ShieldActionHost,
  partId: string,
  nextMode: ShieldModuleMountMode
): void {
  if (!host.doc || !host.board) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.role !== 'module-bridge' || part.moduleBridgeMode === nextMode) return;
  const patched: ShieldDocument = {
    ...host.doc,
    parts: host.doc.parts.map((p) => (p.id === partId ? { ...p, moduleBridgeMode: nextMode } : p))
  };
  const synced = syncHardwareAndCircuitToShield({
    board: host.board,
    catalog: state.catalog || CATALOG,
    activeModules: state.active,
    circuit: state.circuit,
    existingShield: patched
  });
  const prevDoc = host.doc;
  host.execute({
    label: `Switch Module Mode (${nextMode})`,
    apply: () => synced.doc,
    undo: () => prevDoc
  });
}

function getBoardStackHeightMm(board: BoardProfile | null, doc: ShieldDocument | null): number {
  const mech = board?.mechanical;
  const isTopShield = (doc?.outline.topology ?? 'top-shield') === 'top-shield';
  return mech?.headers[0]?.matingStackHeightMm ?? (isTopShield ? 11 : 8.5);
}

export function changeMountingHoleThreadAction(
  host: ShieldActionHost,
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
  host: ShieldActionHost,
  partId: string,
  rawDrillMm: number
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || part.locked || part.role !== 'mounting-hole') return;
  const drillMm = clampCustomHoleDiameterMm(rawDrillMm);
  const nextFpId = buildCustomMountingHoleFootprintId(drillMm);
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
  host: ShieldActionHost,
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

export function equipHoleWithStandoffAction(host: ShieldActionHost, partId: string): void {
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

export function removeStandoffFromHoleAction(host: ShieldActionHost, partId: string): void {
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
  host: ShieldActionHost,
  partId: string,
  patch: Partial<ShieldStandoffParams>,
  nextSide?: MountingSide
): void {
  if (!host.doc) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || !part.standoff) return;
  const nextSpec = normalizeStandoffParams({ ...part.standoff, ...patch });
  const nextFpId = part.locked ? part.footprintId : buildStandoffFootprintId(nextSpec);
  getFootprintDef(nextFpId);
  const prev = part;
  const next: PlacedShieldPart = {
    ...part,
    footprintId: nextFpId,
    side: nextSide ?? part.side,
    valueLabel: formatStandoffLabel(nextSpec),
    standoff: nextSpec
  };
  host.execute({
    label: `Update Standoff ${part.refDes}`,
    apply: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? next : p)) }),
    undo: (d) => ({ ...d, parts: d.parts.map((p) => (p.id === partId ? prev : p)) })
  });
}

export function equipAllBoardHolesAction(host: ShieldActionHost): void {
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

/**
 * Magnetically snaps a newly placed Standoff/Spacer onto nearby existing mounting holes
 * (including breakout module M2/M2.5/M3 holes) and adopts the hole's matching thread size.
 */
export function findMagneticHoleTarget(
  doc: ShieldDocument,
  rawXUm: IntUm,
  rawYUm: IntUm
): { xUm: IntUm; yUm: IntUm; thread: MetricThreadSize; existingHoleId?: string } | null {
  const snapDistUm = 3000;
  let best: { dist: number; xUm: IntUm; yUm: IntUm; thread: MetricThreadSize; existingHoleId?: string } | null = null;
  const consider = (xUm: IntUm, yUm: IntUm, drillMm: number, existingHoleId?: string): void => {
    const d = Math.hypot(rawXUm - xUm, rawYUm - yUm);
    if (d <= snapDistUm && (!best || d < best.dist)) {
      best = { dist: d, xUm, yUm, thread: inferThreadFromDrillMm(drillMm), existingHoleId };
    }
  };

  for (const p of doc.parts) {
    if (p.role === 'mounting-hole') {
      const fp = getFootprintDef(p.footprintId);
      consider(p.xUm, p.yUm, (fp?.pads[0]?.drillUm ?? 3200) / 1000, p.id);
    } else if (p.role === 'module-bridge' && p.sourceModuleCompId && p.moduleBridgeMode !== 'cable-breakout') {
      const comp = (state.catalog || CATALOG).components.find((c) => c.id === p.sourceModuleCompId);
      for (const mh of comp?.shieldBridge?.physicalMm?.mountingHoles || []) {
        const w = transformLocalToWorldUm(mmToUm(mh.xMm), mmToUm(mh.yMm), p);
        consider(w.xUm, w.yUm, mh.drillMm);
      }
    }
  }
  return best;
}

export function placePartWithSnapAction(
  host: ShieldActionHost,
  footprintId: string,
  rawXUm: IntUm,
  rawYUm: IntUm,
  gridUm: IntUm,
  activeSide: MountingSide,
  rotationDeg = 0
): PlacedShieldPart | null {
  if (!host.doc) return null;
  const isStandoffFp = Boolean(parseStandoffFootprintId(footprintId));
  let xUm = snapUm(rawXUm, gridUm);
  let yUm = snapUm(rawYUm, gridUm);
  let resolvedFpId = footprintId;
  let side: MountingSide = isStandoffFp
    ? (host.doc.outline.topology === 'top-shield' ? 'bottom' : 'top')
    : activeSide;
  let standoffOverride: ShieldStandoffParams | undefined;

  if (isStandoffFp) {
    const snapTarget = findMagneticHoleTarget(host.doc, rawXUm, rawYUm);
    if (snapTarget) {
      if (snapTarget.existingHoleId) {
        equipHoleWithStandoffAction(host, snapTarget.existingHoleId);
        return host.doc.parts.find((p) => p.id === snapTarget.existingHoleId) || null;
      }
      xUm = snapTarget.xUm;
      yUm = snapTarget.yUm;
      side = 'top';
      standoffOverride = makeDefaultStandoffParams(8.5, snapTarget.thread);
      resolvedFpId = buildStandoffFootprintId(standoffOverride);
    }
  }

  const part = createPlacedPart(host.doc, resolvedFpId, xUm, yUm, {
    side,
    rotationDeg: ((rotationDeg % 360) + 360) % 360,
    ...(standoffOverride ? { standoff: standoffOverride } : {})
  });
  if (!part) return null;
  host.execute(cmdPlacePart(part));
  return part;
}

export function applyCustomOutlineAction(
  host: ShieldActionHost,
  nextRect: ShieldOutlineRectUm,
  opts?: {
    readonly ignoredCutoutZoneIds?: ReadonlyArray<string>;
    readonly autoCutoutKeepOuts?: boolean;
    readonly cornerRadiusUm?: IntUm;
    readonly label?: string;
    readonly prevDocOverride?: ShieldDocument;
  }
): void {
  if (!host.doc || !host.board) return;
  const prevDoc = opts?.prevDocOverride || host.doc;
  const nextDoc = rebuildShieldOutlineFromRect(prevDoc, host.board, nextRect, opts);
  host.execute({
    label: opts?.label || 'Resize Shield Outline',
    apply: () => nextDoc,
    undo: () => prevDoc
  });
}

export function toggleCutoutZoneAction(host: ShieldActionHost, zoneId: string): void {
  if (!host.doc || !host.board) return;
  const curIgnored = new Set(host.doc.outline.ignoredCutoutZoneIds || []);
  if (curIgnored.has(zoneId)) curIgnored.delete(zoneId);
  else curIgnored.add(zoneId);
  applyCustomOutlineAction(host, getEditableBaseRectUm(host.doc.outline), {
    ignoredCutoutZoneIds: Array.from(curIgnored),
    autoCutoutKeepOuts: true,
    label: `Toggle Keep-Out Cutout (${zoneId})`
  });
}

export function toggleAutoCutoutAction(host: ShieldActionHost, enabled: boolean): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, getEditableBaseRectUm(host.doc.outline), {
    autoCutoutKeepOuts: enabled,
    label: enabled ? 'Enable Auto Keep-Out Cutouts' : 'Disable Auto Keep-Out Cutouts'
  });
}

export function fitOutlineToBaseboardAction(host: ShieldActionHost): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, computeFullBoardOutlineRectUm(host.doc, host.board), {
    label: 'Fit Shield to Baseboard'
  });
}

export function compactOutlineToPartsAction(host: ShieldActionHost): void {
  if (!host.doc || !host.board) return;
  applyCustomOutlineAction(host, computeCompactOutlineRectUm(host.doc, host.board), {
    label: 'Compact Shield to Parts'
  });
}
