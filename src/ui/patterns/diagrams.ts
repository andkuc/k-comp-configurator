// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compile-Time-Exhaustive SVG Diagram Registry for All 23 Structure Patterns (Zero <filter>)
import type { PatternId } from '../../types';
import { createDiagramPalette, type PatternDiagramRenderer } from './diagram-primitives';
import { CORE_DIAGRAMS } from './diagrams-core';
import { SIGNAL_HW_DIAGRAMS } from './diagrams-signal-hw';

export const PATTERN_DIAGRAMS = {
  ...CORE_DIAGRAMS,
  ...SIGNAL_HW_DIAGRAMS
} satisfies Record<PatternId, PatternDiagramRenderer>;

export function renderPatternDiagramSvg(id: PatternId, accent: string, light: boolean): string {
  const palette = createDiagramPalette(accent, light);
  return PATTERN_DIAGRAMS[id](palette);
}
