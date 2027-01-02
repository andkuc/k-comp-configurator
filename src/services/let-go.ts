// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lets go of what the app is done with: a port, a reader, a lock (#213)

/**
 * Runs `end` right away and waits for it. An error is dropped: when somebody pulls out the plug, the browser has closed everything
 * already and says so at each of these steps. Nothing that could still go wrong depends on them.
 */
export async function letGo(end: () => unknown): Promise<void> {
  try {
    await end();
  } catch {
    // See above
  }
}
