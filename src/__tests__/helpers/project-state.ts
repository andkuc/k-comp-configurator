// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project, open for writing: a test puts a design together without undo steps and drawings. The app itself changes it with
// the actions in `store/project` only.
import { boardOf } from '../../boards';
import { deriveWorkspace } from '../../core/derive-workspace';
import { dropDerived } from '../../store/derived';
import { serializeProjectDocument } from '../../store/project';
import { state as readable } from '../../store/state';
import type { BoardProfile, DerivedWorkspace, ProjectState } from '../../types';

export const state = readable as unknown as ProjectState;

/** Puts the project on this board, with the breadboard carrier the board starts with. */
export function useBoard(boardId: string): BoardProfile {
  const board = boardOf({ boardId });
  state.boardId = board.id;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  dropDerived();
  return board;
}

/** Everything that follows from the project as it is now. The app keeps this result until the next change (`projectStore.getDerived()`). */
export const derive = (): DerivedWorkspace => deriveWorkspace(state);

/** The whole project as text, to compare two moments. */
export const captureSnapshot = (): string => JSON.stringify(serializeProjectDocument());
