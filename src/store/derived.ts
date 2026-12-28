// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The derived data of the live project, kept until it changes
import { deriveWorkspace } from '../core/derive-workspace';
import { state } from '../core/state';
import type { DerivedWorkspace } from '../types';

let latest: DerivedWorkspace | null = null;

/** The derived data of the project as it is now. They are worked out once per change, by whoever asks first. */
export const getDerived = (): DerivedWorkspace => (latest ??= deriveWorkspace(state));

/** After a change: what was derived before does not count any more. */
export function dropDerived(): void {
  latest = null;
}
