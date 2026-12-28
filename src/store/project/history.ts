// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The undo and redo steps of the project. A step keeps only the parts that it changed, so undoing it leaves the others alone.
import { MAX_HISTORY } from '../../core/constants';
import { appBus } from '../bus';
import type { ProjectPart } from '../../types';
import { PROJECT_PARTS, type ProjectContent } from './snapshot';

export interface HistoryStep {
  /** What the parts were like before the step, or after it when the step waits for redo. */
  readonly parts: Partial<ProjectContent>;
  /** Changes with the same key go into one step, as long as it is the last one. */
  readonly mergeKey?: string;
}
export type HistoryDirection = 'undo' | 'redo';

const steps: Record<HistoryDirection, HistoryStep[]> = { undo: [], redo: [] };
let recorded = 0;

/** Grows with every new step: tells an undo that had to wait whether the project went on in the meantime. */
export const getRecordedSteps = (): number => recorded;

export const getHistoryDepth = (): Readonly<Record<HistoryDirection, number>> => ({ undo: steps.undo.length, redo: steps.redo.length });
export const canUndoProject = (): boolean => steps.undo.length > 0;
export const canRedoProject = (): boolean => steps.redo.length > 0;

export const pickParts = (content: ProjectContent, parts: ReadonlyArray<ProjectPart>): Partial<ProjectContent> =>
  Object.fromEntries(parts.map((part) => [part, content[part]]));

const partsOf = (step: HistoryStep): ProjectPart[] => PROJECT_PARTS.filter((part) => step.parts[part] !== undefined);

/** Adds a step for `parts`, or lets the last one grow. A step that ends where it began is gone again. */
export function recordStep(before: ProjectContent, after: ProjectContent, parts: ReadonlyArray<ProjectPart>, mergeKey?: string): void {
  const last = steps.undo.at(-1);
  const grown = mergeKey !== undefined && last?.mergeKey === mergeKey ? steps.undo.pop() : undefined;
  const step: HistoryStep = { parts: { ...pickParts(before, parts), ...grown?.parts }, mergeKey };
  if (!grown || partsOf(step).some((part) => step.parts[part] !== after[part])) steps.undo.push(step);
  if (steps.undo.length > MAX_HISTORY) steps.undo.shift();
  steps.redo = [];
  recorded++;
  appBus.emit('history:updateButtons');
}

export const peekStep = (direction: HistoryDirection): HistoryStep | undefined => steps[direction].at(-1);

/** Moves the last step over to the other side, where it keeps what its parts are like now. */
export function turnStep(direction: HistoryDirection, now: ProjectContent): void {
  const step = steps[direction].pop();
  if (step) steps[direction === 'undo' ? 'redo' : 'undo'].push({ parts: pickParts(now, partsOf(step)) });
}

export function resetHistory(): void {
  steps.undo = [];
  steps.redo = [];
  recorded = 0;
}
