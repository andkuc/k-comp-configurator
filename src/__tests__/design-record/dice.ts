// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Chance that comes out the same every time (#210)

export interface Dice {
  /** A whole number from 0 to `count - 1`. */
  below(count: number): number;
  /** One entry of the list, `undefined` when it is empty. */
  pick<T>(list: ReadonlyArray<T>): T | undefined;
  /** True once in `times` throws. */
  onceIn(times: number): boolean;
}

/** The same `seed` throws the same numbers (mulberry32). */
export function createDice(seed: number): Dice {
  let a = seed;
  const below = (count: number): number => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) % count;
  };
  return {
    below,
    pick: (list) => (list.length ? list[below(list.length)] : undefined),
    onceIn: (times) => below(times) === 0
  };
}

const CLOCK_START_MS = Date.UTC(2026, 0, 1);

/** IDs of parts hold the time and a random number. While `run` works, both follow from `seed` alone. */
export async function withFixedChance<T>(seed: number, run: () => T | Promise<T>): Promise<T> {
  const { now } = Date;
  const { random } = Math;
  const dice = createDice(seed);
  Date.now = () => CLOCK_START_MS + seed;
  Math.random = () => dice.below(1e9) / 1e9;
  try {
    return await run();
  } finally {
    Date.now = now;
    Math.random = random;
  }
}
