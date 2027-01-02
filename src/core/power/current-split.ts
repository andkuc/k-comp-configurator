// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How the current of a source splits up: a fuse or a regulator gets only what leads through it (100% DOM-Free)
import type { SupplyStage } from '../../types';

/** One way out of a source, to the board or to a load. `ma` is what is used at its end. */
export interface Branch {
  readonly stages: ReadonlyArray<SupplyStage>;
  readonly ma: number;
}

export interface CurrentSplit {
  /** What flows from the source, including what the regulators need for themselves (`ownMa`). */
  readonly loadMa: number;
  readonly ownMa: number;
  /** What flows into a part, and what of it is used behind it. The difference is what the regulators need. */
  readonly into: (stage: SupplyStage) => number;
  readonly usedBehind: (stage: SupplyStage) => number;
}

const quiescentMa = (stage: SupplyStage): number => (stage.kind === 'linear-regulator' ? (stage.quiescentMa ?? 0) : 0);
const sumOf = (branches: ReadonlyArray<Branch>): number => branches.reduce((sum, { ma }) => sum + ma, 0);

/** The board has parts with names of its own, so `U2` alone does not say which one is meant: that of the board has other values. */
const keyOf = (stage: SupplyStage): string => JSON.stringify(stage);

/** Each part once, also when several branches lead through it. */
export const partsOf = (branches: ReadonlyArray<Branch>): SupplyStage[] => [...new Map(branches.flatMap((b) => b.stages).map((s) => [keyOf(s), s])).values()];

/** `measuredMa` (0 = not measured) replaces the sum. Only the source is measured, so the branches share it as they were estimated. */
export function splitCurrent(branches: ReadonlyArray<Branch>, measuredMa: number): CurrentSplit {
  const ownOf = (some: ReadonlyArray<Branch>): number => partsOf(some).reduce((sum, s) => sum + quiescentMa(s), 0);
  const ownMa = ownOf(branches);
  const estimated = sumOf(branches);
  const loadMa = measuredMa > 0 ? measuredMa : estimated + ownMa;
  const used = Math.max(0, loadMa - ownMa);
  const through = (stage: SupplyStage): Branch[] => branches.filter((b) => b.stages.some((s) => keyOf(s) === keyOf(stage)));
  const usedBehind = (stage: SupplyStage): number => (estimated > 0 ? sumOf(through(stage)) / estimated : 1) * used;
  return { loadMa, ownMa, usedBehind, into: (stage) => usedBehind(stage) + ownOf(through(stage)) };
}
