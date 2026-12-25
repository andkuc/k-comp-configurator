// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, DOM-Free SRAM Estimator Facade for Structure Patterns (delegates to PatternRegistry)
import type { CodeBlockInstance, PatternEvalContext } from '../types';
import { computePatternsSram } from './patterns';

export function computeCodeBlocksSramFromList(
  blocks: ReadonlyArray<CodeBlockInstance> | null | undefined,
  ctx?: PatternEvalContext
): number {
  return computePatternsSram(blocks, ctx);
}
