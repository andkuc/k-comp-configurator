// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The one way to change the project (#54): undo step, derived data, drawing and draft follow from what really changed, so no
// caller has to think of them.
import { isInProject } from '../../core/canvas-selection';
import { project } from '../project-state';
import type { ProjectPart, ProjectState } from '../../types';
import { appBus } from '../bus';
import { canvasSelection } from '../canvas-selection';
import { dropDerived } from '../derived';
import { uiSessionStore } from '../ui-session';
import { recordStep } from './history';
import { PROJECT_PARTS, readContent, type ProjectContent } from './snapshot';

const REDRAW_SOON_MS = 180;

export interface ChangeOptions<T> {
  /** `false`: no undo step, for texts, for settings of the view and for the Shield, which has steps of its own. */
  readonly step?: boolean;
  /** Changes in a row with the same key are one step: a visit of a text field. */
  readonly mergeKey?: string;
  /** Parts the step keeps even if they did not change. A new design keeps name and charter of the old one (`design:replaced`). */
  readonly keeps?: ReadonlyArray<ProjectPart>;
  /** `soon`: once after a run of quick changes. `always`: also without a change, for a design that was replaced. */
  readonly redraw?: 'now' | 'soon' | 'always';
  /** Runs before the drawing, when the step is there already. */
  readonly beforeDraw?: (result: T) => void;
}

export interface ProjectChange<T> {
  /** Something is different now. Without that there is no undo step, and redo stays. */
  readonly changed: boolean;
  readonly result: T;
}

let editing = false;
let redrawTimer: ReturnType<typeof setTimeout> | null = null;

function cancelRedraw(): void {
  if (redrawTimer !== null) clearTimeout(redrawTimer);
  redrawTimer = null;
}

function redraw(when: 'now' | 'soon'): void {
  cancelRedraw();
  if (when === 'soon') redrawTimer = setTimeout(() => redraw('now'), REDRAW_SOON_MS);
  else appBus.emit('workspace:recompute');
}

/** What was selected or open may be gone now, or it came back under another ID (undo, a file). */
function forgetWhatIsGone(): void {
  const selection = canvasSelection.get();
  if (selection && !isInProject(project, selection)) canvasSelection.set(null);
  const { editingBlockId } = uiSessionStore.get();
  if (!project.codeBlocks.some((b) => b.blockId === editingBlockId)) uiSessionStore.patch({ editingBlockId: null });
}

/** All that follows from an edit. */
function settle(before: ProjectContent, boardId: string, opts: Omit<ChangeOptions<never>, 'beforeDraw'>, beforeDraw?: () => void): boolean {
  const after = readContent();
  const parts = PROJECT_PARTS.filter((part) => after[part] !== before[part]);
  const changed = parts.length > 0;
  if (changed) {
    dropDerived();
    if (opts.step !== false) recordStep(before, after, PROJECT_PARTS.filter((part) => parts.includes(part) || opts.keeps?.includes(part)), opts.mergeKey);
  }
  try {
    forgetWhatIsGone();
    if (project.boardId !== boardId) appBus.emit('board:changed', { boardId: project.boardId });
    beforeDraw?.();
    if (opts.redraw === 'always' || parts.includes('design') || parts.includes('view')) redraw(opts.redraw === 'soon' ? 'soon' : 'now');
  } finally {
    if (changed) appBus.emit('project:changed', { parts }); // the draft needs it most when the drawing failed (#213)
  }
  return changed;
}

/**
 * Runs `edit` on the project. Whatever is different afterwards becomes one undo step, is drawn, and goes into the draft. An edit
 * that fails halfway can be undone like any other. `edit` must not wait for anything and must not call this function again.
 */
export function changeProject<T>(edit: (project: ProjectState) => T, opts: ChangeOptions<T> = {}): ProjectChange<T> {
  if (editing) throw new Error('changeProject() inside of an edit: do both in one edit');
  const before = readContent();
  const { boardId } = project;
  let result: T;
  editing = true;
  try {
    result = edit(project);
  } catch (err) {
    editing = false;
    settle(before, boardId, opts);
    throw err;
  }
  editing = false;
  return { changed: settle(before, boardId, opts, () => opts.beforeDraw?.(result)), result };
}

/** For tests: no drawing left over from the test before. */
export function resetChanges(): void {
  editing = false;
  cancelRedraw();
}
