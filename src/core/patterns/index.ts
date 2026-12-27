// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Public Barrel for Pure, DOM-Free Structure Patterns Domain Core
export {
  PATTERN_REGISTRY,
  PATTERN_LIST,
  isPatternId,
  getPatternSpec,
  isPatternProfileCompatible,
  listAvailablePatterns,
  estimatePatternSram,
  computePatternsSram
} from './registry';
export { batteryWarnV } from './defs-hw-context';
export {
  resolveDefaultPatternConfig,
  normalizePatternConfig,
  resolveFieldBounds,
  resolveFieldDefault,
  resolveFieldOptions
} from './config-normalizer';
export {
  PatternNameScope,
  clampInt,
  cleanIdent,
  toUpperMacro,
  toSnakeIdent,
  capFirst,
  parseUpperList,
  parseCharList,
  parseIntList,
  resolveParserSource,
  resolveParserSourceLabel,
  getBoardInterruptPinOptions,
  resolveBoardPinNumber
} from './validators';
export {
  PATTERN_GUIDE_SNIPPETS,
  getPatternGuideSnippet,
  type PatternGuideSnippet
} from './guide-snippets';
