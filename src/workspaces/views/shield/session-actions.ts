// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Silkscreen Graphics, Package / Module Mount-Mode Switching & Snapped Part Placement for ShieldSessionStore
import type {
  BoardProfile,
  CircuitPartInstance,
  IntUm,
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  ShieldDocument,
  ShieldModuleMountMode,
  ShieldStandoffParams
} from '../../../types';
import { CATALOG } from '../../../catalog';
import {
  getDiscretePartDef,
  mapLogicalPinsToFootprintPads,
  resolvePartPackageId,
  setPartPreferredPackage,
  syncHardwareAndCircuitToShield,
  updateDiscretePartParams
} from '../../../core/circuit';
import {
  buildStandoffFootprintId,
  cmdPlacePart,
  cmdUpsertGraphic,
  createPlacedPart,
  getFootprintDef,
  getOutlineBoundsUm,
  inferThreadFromDrillMm,
  isUprightModule,
  makeDefaultStandoffParams,
  mmToUm,
  parseStandoffFootprintId,
  snapUm,
  transformLocalToWorldUm,
  type ShieldCommand
} from '../../../core/shield';
import { state } from '../../../core/state';
import { equipHoleWithStandoffAction } from './session-mounting';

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

/** The part of the circuit that a part on the Shield stands for. */
export function findSourcePart(host: Pick<ShieldActionHost, 'doc'>, partId: string): CircuitPartInstance | undefined {
  const sourceId = host.doc?.parts.find((p) => p.id === partId)?.sourceCircuitPartId;
  return sourceId ? state.circuit?.parts.find((p) => p.id === sourceId) : undefined;
}

/**
 * Measures from the card of a battery holder. They belong to the battery in the circuit; its footprint follows from them.
 * Only the entries that change are written and taken back, so other changes to the circuit in between stay.
 */
export function updateBatteryHolderAction(host: ShieldActionHost, partId: string, patch: Readonly<Record<string, number | string>>): void {
  const before = findSourcePart(host, partId);
  if (!before) return;

  const write = (doc: ShieldDocument, entries: Readonly<Record<string, number | string | boolean>>): ShieldDocument => {
    if (!state.circuit) return doc;
    state.circuit = updateDiscretePartParams(state.circuit, before.id, entries);
    const part = state.circuit.parts.find((p) => p.id === before.id);
    if (!part) return doc;
    const { customParts, customFootprints } = state.circuit;
    const footprintId = resolvePartPackageId(part, customParts, customFootprints);
    const padNets = mapLogicalPinsToFootprintPads(getDiscretePartDef(part.partDefId, customParts), footprintId, part.pinNets);
    return { ...doc, parts: doc.parts.map((p) => (p.id === partId ? { ...p, footprintId, padNets, electricalParams: { ...part.params } } : p)) };
  };
  const back = Object.fromEntries(Object.keys(patch).map((key) => [key, before.params[key] ?? '']));
  host.execute({ label: `Measure Holder ${before.refDes}`, apply: (doc) => write(doc, patch), undo: (doc) => write(doc, back) });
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
      const phys = comp?.shieldBridge?.physicalMm;
      // Holes of an upright module are in its vertical PCB, so they never line up with Shield standoffs
      if (isUprightModule(phys)) continue;
      for (const mh of phys?.mountingHoles || []) {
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
