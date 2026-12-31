// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// How tests wait (#254). No other file does it on its own: `[WAITING]` in `npm run check:arch`.
import { vi } from 'vitest';

/** The longest wait. Shorter than the limit of a test (`testTimeout` in vite.config.ts), so a failure names what is missing. */
export const WAIT_MS = 15_000;

/** Waits until `check` throws nothing any more and gives what it returns. On a slow computer that takes longer, but it does not fail. */
export const until = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: WAIT_MS });

/** Lets time pass, for the middle of something or to see that nothing happens. For a result there is `until()`. */
export const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** Lets everything run that is ready to: promises, `queueMicrotask()` and mutation observers. */
export const nextTask = (): Promise<void> => pause(0);
