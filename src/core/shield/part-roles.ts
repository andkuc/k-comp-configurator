// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which parts belong to the Shield alone, and which come from the Hardware view (#222, #240)
import type { PlacedShieldPart, ShieldDocument } from '../../types';

type PartRole = PlacedShieldPart['role'];

const MECHANICAL_ROLES: ReadonlySet<PartRole> = new Set<PartRole>(['base-header', 'mounting-hole', 'standoff', 'jumper']);

/** The headers of the board, holes, standoffs and wire jumpers. Every other part is one of the circuit or a module. */
export function isMechanicalRole(role: PartRole): boolean {
  return MECHANICAL_ROLES.has(role);
}

/** The parts of the circuit and the modules, as parts list, counter and schematic show them. */
export function listPartsFromHardware(doc: ShieldDocument | null): PlacedShieldPart[] {
  return doc?.parts.filter((p) => !isMechanicalRole(p.role)) ?? [];
}
