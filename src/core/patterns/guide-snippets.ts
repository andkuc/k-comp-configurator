// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compile-Time-Exhaustive Registry of Language-Adaptive Pattern & Anti-Pattern Code Snippets (Separated from i18n)
import type { PatternId } from '../../types';
import { CORE_GUIDE_SNIPPETS, type PatternGuideSnippet } from './guide-snippets-core';
import { SIGNAL_HW_GUIDE_SNIPPETS } from './guide-snippets-signal-hw';

export type { PatternGuideSnippet };

export const PATTERN_GUIDE_SNIPPETS: Record<PatternId, PatternGuideSnippet> = {
  ...CORE_GUIDE_SNIPPETS,
  ...SIGNAL_HW_GUIDE_SNIPPETS
};

export function getPatternGuideSnippet(id: PatternId): PatternGuideSnippet {
  return PATTERN_GUIDE_SNIPPETS[id];
}
