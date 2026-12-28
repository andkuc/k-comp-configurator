// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// After a drag, a pan or a pinch the browser still sends a click, to whatever lies under the pointer by then.

/** Long enough for the click of a finger, too short for a click somebody means. */
export const CLICK_GUARD_MS = 100;

let ignoreUntil = 0;

/** The click that follows is not meant for the element below. */
export function ignoreNextClick(): void {
  ignoreUntil = Date.now() + CLICK_GUARD_MS;
}

export const isClickIgnored = (): boolean => Date.now() < ignoreUntil;

/** For tests: nothing left over from the test before. */
export function resetClickGuard(): void {
  ignoreUntil = 0;
}
