// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Nudge Steps (#96, concept §9.3): moves the selected part, group or graphic in exact steps, for fingers that cannot hit a
// 0.1 mm target. The steps are a running drag until `commit()`, so holding an arrow is one undo step. DOM-free.
import { snapUm } from '../../../core/shield';
import type { ShieldTransientStates } from './interaction';
import type { ShieldSessionStore } from './session-store';
import { getMovableSelection } from './touch-hits';

export type NudgeStep = 'grid' | 'grid5' | 'fine';
export const NUDGE_STEPS: readonly NudgeStep[] = ['grid', 'grid5', 'fine'];

const FINE_STEP_UM = 100;

export interface NudgeHost {
  readonly store: ShieldSessionStore;
  readonly transient: ShieldTransientStates;
  dropDrag(): void;
  cancelDrag(): void;
  drawCanvas(): void;
}

export interface NudgeController {
  readonly active: boolean;
  /** One step on screen: `dx`, `dy` are -1, 0 or 1. Returns `false` without a movable selection. */
  move(dx: number, dy: number, step: NudgeStep): boolean;
  commit(): void;
  cancel(): void;
}

export function nudgeStepUm(store: ShieldSessionStore, step: NudgeStep): number {
  return step === 'fine' ? FINE_STEP_UM : store.gridUm * (step === 'grid5' ? 5 : 1);
}

/** From off the grid the first step ends on the next grid line in that direction, afterwards it is a full step. */
export function nextNudgePosUm(posUm: number, dir: number, stepUm: number, gridUm: number | null): number {
  if (dir === 0) return posUm;
  if (gridUm === null || snapUm(posUm, gridUm) === posUm) return posUm + dir * stepUm;
  const line = (dir > 0 ? Math.ceil(posUm / gridUm) : Math.floor(posUm / gridUm)) * gridUm;
  return line + dir * (stepUm - gridUm);
}

export function createNudge(host: NudgeHost): NudgeController {
  const { store, transient } = host;
  let run: { startXUm: number; startYUm: number; xUm: number; yUm: number } | null = null;

  const preview = (): void => {
    const sel = getMovableSelection(store);
    if (!run || !sel) return;
    const dxUm = run.xUm - run.startXUm;
    const dyUm = run.yUm - run.startYUm;
    if (sel.kind === 'part') {
      transient.select.partDrag = {
        partId: sel.id, origXUm: run.startXUm, origYUm: run.startYUm, grabOffXUm: 0, grabOffYUm: 0, curXUm: run.xUm, curYUm: run.yUm
      };
    } else if (sel.kind === 'graphic') {
      transient.draw.graphicDrag = { graphicId: sel.id, startXUm: run.startXUm, startYUm: run.startYUm, dxUm, dyUm };
    } else {
      transient.tools.groupDrag = { startXUm: run.startXUm, startYUm: run.startYUm, dxUm, dyUm };
    }
    host.drawCanvas();
  };

  return {
    get active(): boolean {
      return run !== null;
    },
    move(dx, dy, step) {
      const sel = getMovableSelection(store);
      if (!sel) return false;
      run ??= { startXUm: sel.xUm, startYUm: sel.yUm, xUm: sel.xUm, yUm: sel.yUm };
      const grid = step === 'fine' ? null : store.gridUm;
      const stepUm = nudgeStepUm(store, step);
      // Arrows mean the screen; seen from below, x runs the other way (#73)
      run.xUm = nextNudgePosUm(run.xUm, store.viewFromBelow ? -dx : dx, stepUm, grid);
      run.yUm = nextNudgePosUm(run.yUm, dy, stepUm, grid);
      preview();
      return true;
    },
    commit() {
      if (!run) return;
      run = null;
      host.dropDrag();
    },
    cancel() {
      if (!run) return;
      run = null;
      host.cancelDrag();
    }
  };
}
