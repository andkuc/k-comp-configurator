// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Silkscreen Graphics, Package / Module Mount-Mode Switching & Snapped Part Placement for ShieldSessionStore
import type {
  BoardProfile,
  CircuitDocument,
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
  canRemount,
  cmdPlacePart,
  cmdUpsertGraphic,
  createPlacedPart,
  findQrPlaceUm,
  getFootprintDef,
  inferThreadFromDrillMm,
  isUprightModule,
  makeDefaultStandoffParams,
  mmToUm,
  parseStandoffFootprintId,
  snapUm,
  transformLocalToWorldUm,
  type ShieldCommand
} from '../../../core/shield';
import { getDerived } from '../../../store/derived';
import { state } from '../../../store/state';
import { equipHoleWithStandoffAction } from './session-mounting';

export interface ShieldActionHost {
  doc: ShieldDocument | null;
  board: BoardProfile | null;
  execute(cmd: ShieldCommand): void;
}

/** The Shield with the modules and the circuit of the project as they are today. `existing` is the one so far, without it a new one starts. */
export const syncWithProject = (board: BoardProfile, existing: ShieldDocument | null): ShieldDocument =>
  syncHardwareAndCircuitToShield({
    board,
    catalog: CATALOG,
    activeModules: state.active,
    circuit: state.circuit,
    existingShield: existing,
    boardMa: getDerived().usbCurrent.total
  }).doc;

export function toggleSilkscreenQrAction(host: ShieldActionHost, text: string): void {
  if (!host.doc || !host.board) return;
  const existing = host.doc.graphics.find((g) => g.kind === 'qr-project') || null;
  if (existing) {
    host.execute(cmdUpsertGraphic(existing, null, 'Remove Silkscreen QR'));
    return;
  }
  const sizeUm = 9000;
  host.execute(
    cmdUpsertGraphic(
      null,
      {
        id: 'qr_project_1',
        layer: 'F.SilkS',
        kind: 'qr-project',
        ...findQrPlaceUm(host.doc, host.board, sizeUm),
        sizeUm,
        text: text.slice(0, 120)
      },
      'Add Silkscreen QR'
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
  const packageOf = (partInCircuit: string, packageId: string | undefined) => (circuit: CircuitDocument): CircuitDocument =>
    setPartPreferredPackage(circuit, partInCircuit, packageId);
  host.execute({
    label: `Change Package ${part.refDes} -> ${nextFootprintId}`,
    ...(circuitPart
      ? { circuit: { apply: packageOf(circuitPart.id, nextFootprintId), undo: packageOf(circuitPart.id, circuitPart.preferredPackageId) } }
      : {}),
    apply: (d) => ({
      ...d,
      parts: d.parts.map((p) => (p.id === partId ? { ...p, footprintId: nextFootprintId, padNets: nextPadNets } : p))
    }),
    undo: (d) => ({
      ...d,
      parts: d.parts.map((p) => (p.id === partId ? { ...p, footprintId: prevFp, padNets: prevPads } : p))
    })
  });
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

  const back = Object.fromEntries(Object.keys(patch).map((key) => [key, before.params[key] ?? '']));
  const footprintFromCircuit = (doc: ShieldDocument, circuit?: CircuitDocument | null): ShieldDocument => {
    const part = circuit?.parts.find((p) => p.id === before.id);
    if (!circuit || !part) return doc;
    const footprintId = resolvePartPackageId(part, circuit.customParts, circuit.customFootprints);
    const padNets = mapLogicalPinsToFootprintPads(getDiscretePartDef(part.partDefId, circuit.customParts), footprintId, part.pinNets);
    return { ...doc, parts: doc.parts.map((p) => (p.id === partId ? { ...p, footprintId, padNets, electricalParams: { ...part.params } } : p)) };
  };
  host.execute({
    label: `Measure Holder ${before.refDes}`,
    circuit: {
      apply: (circuit) => updateDiscretePartParams(circuit, before.id, patch),
      undo: (circuit) => updateDiscretePartParams(circuit, before.id, back)
    },
    apply: footprintFromCircuit,
    undo: footprintFromCircuit
  });
}

export function changeModuleBridgeModeAction(
  host: ShieldActionHost,
  partId: string,
  nextMode: ShieldModuleMountMode
): void {
  if (!host.doc || !host.board) return;
  const part = host.doc.parts.find((p) => p.id === partId);
  if (!part || !canRemount(part, nextMode)) return;
  const patched: ShieldDocument = {
    ...host.doc,
    parts: host.doc.parts.map((p) => (p.id === partId ? { ...p, moduleBridgeMode: nextMode } : p))
  };
  const synced = syncWithProject(host.board, patched);
  const prevDoc = host.doc;
  host.execute({
    label: `Switch Module Mode (${nextMode})`,
    apply: () => synced,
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
      const comp = CATALOG.components.find((c) => c.id === p.sourceModuleCompId);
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
