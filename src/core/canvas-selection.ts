// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Whether a selection of the Hardware canvas still points to something in the project
import type { CanvasSelection, ProjectView } from '../types';

/** A wire is there as long as the pins at its ends are on its net. */
export function isInProject({ active, circuit }: Pick<ProjectView, 'active' | 'circuit'>, selection: CanvasSelection): boolean {
  const findModule = (instanceId: string): ProjectView['active'][number] | undefined => active.find((i) => i.instanceId === instanceId);
  const isOnNet = (netId: string, partId: string, pinId: string): boolean =>
    circuit?.parts.find((p) => p.id === partId)?.pinNets[pinId] === netId;

  if (selection.kind === 'module') return Boolean(findModule(selection.instanceId));
  if (selection.kind === 'part') return Boolean(circuit?.parts.some((p) => p.id === selection.partId));
  const { wire } = selection;
  if (wire.kind === 'module') return findModule(wire.instanceId)?.supplyNets?.[wire.modulePinId] === wire.netId;
  if (wire.kind === 'board') return isOnNet(wire.netId, wire.partId, wire.pinId);
  return isOnNet(wire.netId, wire.partAId, wire.pinAId) && isOnNet(wire.netId, wire.partBId, wire.pinBId);
}
