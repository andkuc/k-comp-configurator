// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Structure Patterns State Adapter & Mutation Facade (Zero DOM; delegates domain logic to src/core/patterns/)
import {
  PATTERN_CATEGORIES,
  type CodeBlockInstance,
  type PatternEvalContext,
  type PatternSpec
} from '../types';
import { getActiveBoard } from '../boards';
import { getDriverPackForProfile } from '../catalog';
import { state } from './state';
import { getCodeProfileMeta, normalizeCodeProfile } from './code-profiles';
import { t } from '../i18n/index';
import { appBus } from '../store/bus';
import {
  PATTERN_LIST,
  PATTERN_REGISTRY,
  computePatternsSram,
  getPatternSpec,
  isPatternId,
  listAvailablePatterns,
  normalizePatternConfig,
  parseCharList,
  resolveDefaultPatternConfig,
  resolveParserSource,
  resolveParserSourceLabel
} from './patterns';

export {
  PATTERN_CATEGORIES,
  PATTERN_LIST,
  PATTERN_REGISTRY,
  getPatternSpec,
  isPatternId,
  listAvailablePatterns,
  normalizePatternConfig,
  parseCharList,
  resolveDefaultPatternConfig,
  resolveParserSource,
  resolveParserSourceLabel
};

export function buildPatternEvalContextFromState(): PatternEvalContext {
  const board = getActiveBoard();
  const codeProfile = normalizeCodeProfile(state.codeProfile, board);
  const profileMeta = getCodeProfileMeta(codeProfile, board);
  const activeCompIds = new Set<string>((state.active || []).map((i) => i.compId));
  const activeOnboardIds = new Set<string>(
    Object.entries(state.onboard || {})
      .filter(([, on]) => Boolean(on))
      .map(([id]) => id)
  );

  return {
    board,
    codeProfile,
    language: profileMeta.language,
    activeCompIds,
    activeOnboardIds,
    onboardVariants: { ...(state.onboardVariants || {}) },
    existingInstances: state.codeBlocks || [],
    driverPack: getDriverPackForProfile(codeProfile, board.mcu, board.defaultDriverPackId)
  };
}

export function getBlockDef(type: string): PatternSpec | null {
  return getPatternSpec(type);
}

export function hasBlockType(type: string): boolean {
  return (state.codeBlocks || []).some((b) => b.type === type);
}

export function computeCodeBlocksSram(): number {
  return computePatternsSram(state.codeBlocks, buildPatternEvalContextFromState());
}

export function addCodeBlock(type: string): void {
  const spec = getPatternSpec(type);
  if (!spec) return;
  const ctx = buildPatternEvalContextFromState();
  const existing = (state.codeBlocks || []).filter((b) => b.type === spec.id);
  if (existing.length >= spec.maxInstances) {
    appBus.emit('ui:toast', { msg: t('cb.toastMax', { name: t(`cb.${spec.id}.name`), max: spec.maxInstances }) });
    return;
  }

  appBus.emit('history:push');
  const blk: CodeBlockInstance = {
    blockId: 'blk_' + state.nextBlockInst++,
    type: spec.id,
    config: resolveDefaultPatternConfig(spec, ctx, existing.length)
  };
  state.codeBlocks.push(blk);
  appBus.emit('ui:toast', { msg: t('cb.toastAdded', { name: t(`cb.${spec.id}.name`) }) });
  appBus.emit('workspace:recompute');
}

export function removeCodeBlock(blockId: string): void {
  const blk = (state.codeBlocks || []).find((b) => b.blockId === blockId);
  if (!blk) return;
  appBus.emit('history:push');
  state.codeBlocks = state.codeBlocks.filter((b) => b.blockId !== blockId);
  if (state.editingBlockId === blockId) state.editingBlockId = null;
  appBus.emit('codeblock:spotlight', { blockId: null });
  appBus.emit('workspace:recompute');
}
