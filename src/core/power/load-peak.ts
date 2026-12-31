// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which loads draw the most together: two that need a switch or a pin in different positions never run at the same time (100% DOM-Free)
import type { CircuitPartInstance } from '../../types';
import { loadMaOf } from './connector-loads';
import { areOpenTogether, type Positions } from './ways';

/** A connector with a load, and the positions of switches, transistors and pins in which its current flows. Each of them is enough. */
export interface LoadRuns {
  readonly part: CircuitPartInstance;
  readonly runs: ReadonlyArray<Positions>;
}

/** So many parts are tried in both of their positions. With more of them all loads count: rather too much current than too little. */
const TRIED_AT_ONCE = 10;

export const totalMaOf = (loads: ReadonlyArray<LoadRuns>): number => loads.reduce((sum, { part }) => sum + loadMaOf(part), 0);

/** The loads that draw the most at the same time. Only a part that some of them need in one position and some in the other makes a difference. */
export function pickPeak(loads: ReadonlyArray<LoadRuns>): ReadonlyArray<LoadRuns> {
  const listNeeded = (level: 0 | 1): string[] =>
    [...new Set(loads.flatMap(({ runs }) => runs.flatMap((run) => [...run].filter(([, at]) => at === level).map(([partId]) => partId))))];
  const inOther = new Set(listNeeded(1));
  const disputed = listNeeded(0).filter((partId) => inOther.has(partId));
  if (disputed.length > TRIED_AT_ONCE) return loads;
  let peak: ReadonlyArray<LoadRuns> = [];
  // Each number stands for one choice: its binary digits say which of the parts are in position 1.
  for (let choice = 0; choice < 2 ** disputed.length; choice++) {
    const positions: Positions = new Map(disputed.map((partId, i) => [partId, choice & (1 << i) ? 1 : 0]));
    const running = loads.filter(({ runs }) => runs.some((run) => areOpenTogether(run, positions)));
    if (totalMaOf(running) > totalMaOf(peak)) peak = running;
  }
  return peak;
}
