// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which loads draw the most together: two that need a switch or a pin in different positions never run at the same time (100% DOM-Free)
import { areOpenTogether, type Positions } from './ways';

/** Something that draws current. */
export interface Draw {
  readonly ma: number;
  /** The positions of switches, transistors and pins in which it does. Each of them is enough, and without this list it always does. */
  readonly runs?: ReadonlyArray<Positions>;
}

/** So many parts are tried in both of their positions. With more of them all loads count: rather too much current than too little. */
const TRIED_AT_ONCE = 10;

export const totalMaOf = (draws: ReadonlyArray<Draw>): number => draws.reduce((sum, { ma }) => sum + ma, 0);

/** The loads that draw the most at the same time. Only a part that some of them need in one position and some in the other makes a difference. */
export function pickPeak<T extends Draw>(loads: ReadonlyArray<T>): ReadonlyArray<T> {
  const listNeeded = (level: 0 | 1): string[] =>
    [...new Set(loads.flatMap(({ runs = [] }) => runs.flatMap((run) => [...run].filter(([, at]) => at === level).map(([partId]) => partId))))];
  const inOther = new Set(listNeeded(1));
  const disputed = listNeeded(0).filter((partId) => inOther.has(partId));
  if (disputed.length > TRIED_AT_ONCE) return loads;
  let peak: ReadonlyArray<T> = [];
  // Each number stands for one choice: its binary digits say which of the parts are in position 1.
  for (let choice = 0; choice < 2 ** disputed.length; choice++) {
    const positions: Positions = new Map(disputed.map((partId, i) => [partId, choice & (1 << i) ? 1 : 0]));
    const running = loads.filter(({ runs }) => !runs || runs.some((run) => areOpenTogether(run, positions)));
    if (totalMaOf(running) > totalMaOf(peak)) peak = running;
  }
  return peak;
}

/** The most they draw at the same time. */
export const peakMaOf = (draws: ReadonlyArray<Draw>): number => totalMaOf(pickPeak(draws));
