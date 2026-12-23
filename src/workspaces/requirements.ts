// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Requirement Check for Workspaces and Sections (#91): one injectable probe, replaced by the capability service in #93
import { isWebHidAvailable, isWebSerialAvailable, isWebUsbAvailable } from '../services';
import type { CapabilityId } from '../types';

/** `undefined` = not probed yet, which counts as available: only a definite "no" disables anything. */
export type CapabilityProbe = (id: CapabilityId) => boolean | undefined;

const defaultProbe: CapabilityProbe = (id) => {
  if (id === 'serial') return isWebSerialAvailable();
  if (id === 'usb') return isWebUsbAvailable();
  if (id === 'hid') return isWebHidAvailable();
  return undefined;
};

let probe: CapabilityProbe = defaultProbe;

/** Replaces the probe; `null` restores the default. */
export function setCapabilityProbe(next: CapabilityProbe | null): void {
  probe = next ?? defaultProbe;
}

/** True when a required capability is definitely missing. Never throws: a failing probe counts as "not probed". */
export function lacksRequirement(requires: readonly CapabilityId[] | undefined): boolean {
  return (requires ?? []).some((id) => {
    try {
      return probe(id) === false;
    } catch (_) {
      return false;
    }
  });
}
