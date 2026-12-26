// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mount Modes of a Module on a Shield: One List for Sync, Inspector & Coach (100% DOM-Free)
import type { ComponentDef, PlacedShieldPart, ShieldModuleMountMode } from '../../types';
import { getFootprintDef } from './footprints';

const ALL_MODES: ReadonlyArray<ShieldModuleMountMode> = ['socket-on-shield', 'solder-on-shield', 'cable-breakout'];
const CABLE_ONLY: ReadonlyArray<ShieldModuleMountMode> = ['cable-breakout'];

/**
 * All mount modes a module can have on a Shield. `shieldBridge.mountModes` names them; without that field a module with a
 * pin table (`physicalMm.pins`) has a header and so all three, and any other one only a cable, so a new module never gets a
 * socket that does not fit it. Empty for what is never on a Shield: no pins, or plugged into the wireless slot of the board.
 */
export function moduleMountModes(def: ComponentDef): ReadonlyArray<ShieldModuleMountMode> {
  if (def.pins.length === 0 || def.onboardWirelessSlot) return [];
  return def.shieldBridge?.mountModes ?? (def.shieldBridge?.physicalMm?.pins?.length ? ALL_MODES : CABLE_ONLY);
}

/** The wanted mode where the module has it, otherwise its default one; `null` for a module that is never on a Shield. */
export function resolveMountMode(def: ComponentDef, wanted?: ShieldModuleMountMode): ShieldModuleMountMode | null {
  const modes = moduleMountModes(def);
  return [wanted, def.shieldBridge?.defaultMode].find((m) => m !== undefined && modes.includes(m)) ?? modes[0] ?? null;
}

/** True when a placed module is not in this mode yet, but can be: only then the coach may advise it. */
export function canRemount(part: PlacedShieldPart, mode: ShieldModuleMountMode): boolean {
  if (part.role !== 'module-bridge' || part.moduleBridgeMode === mode) return false;
  return Boolean(getFootprintDef(part.footprintId)?.mountModes?.includes(mode));
}
