// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Resettable fuses (PPTC) for the lead of a source: values of the data sheet Bourns MF-R, read on 2026-12-27
import type { FuseModel } from '../../types';

export const FUSE_PART_ID = 'fuse';

/**
 * From `https://www.bourns.com/docs/Product-Datasheets/mfr.pdf`, page 1 (values at 23 °C) and page 4 (current at 40 °C).
 * `ohm` is the highest resistance one hour after the fuse has tripped (R1max), so the voltage drop is on the safe side.
 */
export const FUSE_MODELS: ReadonlyArray<FuseModel> = [
  { id: 'MF-R050', holdMa: 500, warmHoldMa: 410, tripMa: 1000, ohm: 1.17, maxV: 60 },
  { id: 'MF-R090', holdMa: 900, warmHoldMa: 730, tripMa: 1800, ohm: 0.47, maxV: 60 },
  { id: 'MF-R110', holdMa: 1100, warmHoldMa: 910, tripMa: 2200, ohm: 0.27, maxV: 30 }
];

export function getFuseModel(id: unknown): FuseModel {
  return FUSE_MODELS.find((m) => m.id === id) ?? FUSE_MODELS[0];
}

/** The smallest fuse that also carries the current in a warm enclosure (40 °C). */
export function pickFuse(loadMa: number): FuseModel {
  return FUSE_MODELS.find((m) => m.warmHoldMa >= loadMa) ?? FUSE_MODELS[FUSE_MODELS.length - 1];
}
