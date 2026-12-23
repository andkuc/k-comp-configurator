// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Requirement Check for Workspaces and Sections (#91): asks the capability service (#93) through one injectable probe
import { probeCapability } from '../services';
import type { CapabilityId } from '../types';

/** `undefined` = nobody can tell, which counts as available: only a definite "no" disables anything. */
export type CapabilityProbe = (id: CapabilityId) => boolean | undefined;

const serviceProbe: CapabilityProbe = (id) => probeCapability(id);

let probe: CapabilityProbe = serviceProbe;

/** Replaces the probe (tests); `null` restores the capability service. */
export function setCapabilityProbe(next: CapabilityProbe | null): void {
  probe = next ?? serviceProbe;
}

/** True when a required capability is definitely missing. Never throws: a failing probe counts as "nobody can tell". */
export function lacksRequirement(requires: readonly CapabilityId[] | undefined): boolean {
  return (requires ?? []).some((id) => {
    try {
      return probe(id) === false;
    } catch (_) {
      return false;
    }
  });
}
