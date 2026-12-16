// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Package Switching, Module Mount-Mode Switching & Silkscreen Graphic Helpers for ShieldSessionStore
import type { BoardProfile, ShieldDocument, ShieldModuleMountMode } from '../../../types';
import { CATALOG } from '../../../catalog';
import {
  getDiscretePartDef,
  mapLogicalPinsToFootprintPads,
  setPartPreferredPackage,
  syncHardwareAndCircuitToShield
} from '../../../core/circuit';
import { cmdUpsertGraphic, getOutlineBoundsUm, type ShieldCommand } from '../../../core/shield';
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
