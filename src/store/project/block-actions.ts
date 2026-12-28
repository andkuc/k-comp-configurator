// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What the user does with technique blocks
import { getPatternSpec, PATTERN_REGISTRY, resolveDefaultPatternConfig } from '../../core/patterns';
import { buildPatternContext } from '../../core/code-blocks';
import { deriveWorkspace } from '../../core/derive-workspace';
import { project } from '../../core/project-state';
import { t } from '../../i18n/index';
import type { CodeBlockInstance, PatternId, ProjectState } from '../../types';
import { appBus } from '../bus';
import { changeProject } from './change';

/**
 * Adds a block with its defaults inside of an edit that changes more than the code. They fit the project as the edit has it by
 * now, e.g. a battery that comes in the same step.
 */
export function appendCodeBlock(p: ProjectState, type: PatternId): void {
  const count = p.codeBlocks.filter((b) => b.type === type).length;
  const config = resolveDefaultPatternConfig(PATTERN_REGISTRY[type], buildPatternContext(p, deriveWorkspace(p)), count);
  p.codeBlocks.push({ blockId: `blk_${p.nextBlockInst++}`, type, config });
}

export function addCodeBlock(type: string): void {
  const spec = getPatternSpec(type);
  if (!spec) return;
  const name = t(`cb.${spec.id}.name`);
  if (project.codeBlocks.filter((b) => b.type === spec.id).length >= spec.maxInstances) {
    appBus.emit('ui:toast', { msg: t('cb.toastMax', { name, max: spec.maxInstances }) });
    return;
  }
  changeProject((p) => appendCodeBlock(p, spec.id));
  appBus.emit('ui:toast', { msg: t('cb.toastAdded', { name }) });
}

export function removeCodeBlock(blockId: string): void {
  if (!project.codeBlocks.some((b) => b.blockId === blockId)) return;
  appBus.emit('codeblock:spotlight', { blockId: null });
  changeProject((p) => { p.codeBlocks = p.codeBlocks.filter((b) => b.blockId !== blockId); });
}

/** Changes a field of a block. `visit` names the stay in a text field: all that is typed in it is one step. */
export function setCodeBlockField(blockId: string, key: string, value: CodeBlockInstance['config'][string], visit?: string): void {
  changeProject((p) => {
    const block = p.codeBlocks.find((b) => b.blockId === blockId);
    if (block) block.config[key] = value;
  }, { mergeKey: visit });
}
