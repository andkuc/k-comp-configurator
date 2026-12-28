// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Copper Zone Actions (#204): changing and deleting a drawn area or the board pour, each one undo step
import type { ShieldCopperZone, ShieldDocument } from '../../../types';
import { cmdUpsertCopperZone, type ShieldCommand } from '../../../core/shield';

export interface ShieldZoneActionHost {
  doc: ShieldDocument | null;
  selectedZoneId: string | null;
  execute(cmd: ShieldCommand): void;
}

/** What can be changed after drawing. Shape and layer stay. */
export type ShieldZonePatch = Partial<Pick<ShieldCopperZone, 'netId' | 'clearanceUm' | 'priority' | 'thermalRelief' | 'removeDeadCopper'>>;

const nameOf = (zone: ShieldCopperZone): string => `${zone.layer} ${zone.netId.replace(/^NET_/, '')}`;

export function updateZoneAction(host: ShieldZoneActionHost, id: string, patch: ShieldZonePatch): boolean {
  const prev = host.doc?.zones.find((z) => z.id === id);
  if (!host.doc || !prev) return false;
  const { clearanceUm, priority, ...rest } = patch;
  const next: ShieldCopperZone = {
    ...prev,
    ...rest,
    ...(clearanceUm === undefined ? {} : { clearanceUm: Math.max(host.doc.rules.minClearanceUm, Math.round(clearanceUm)) }),
    ...(priority === undefined ? {} : { priority: Math.max(0, Math.min(9, Math.round(priority))) })
  };
  if ((Object.keys(patch) as Array<keyof ShieldZonePatch>).every((k) => next[k] === prev[k])) return false; // no change is no step
  host.execute(cmdUpsertCopperZone(prev, next, `Update Copper Pour (${nameOf(next)})`));
  return true;
}

export function deleteZoneAction(host: ShieldZoneActionHost, id: string): boolean {
  const zone = host.doc?.zones.find((z) => z.id === id);
  if (!zone) return false;
  host.execute(cmdUpsertCopperZone(zone, null, `Delete Copper Pour (${nameOf(zone)})`));
  if (host.selectedZoneId === id) host.selectedZoneId = null;
  return true;
}
