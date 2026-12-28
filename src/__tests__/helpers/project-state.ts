// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project, open for writing: a test puts a design together without undo steps and drawings. The app itself changes it with
// the actions in `store/project` only.
import { state as readable } from '../../core/state';
import { serializeProjectDocument } from '../../store/project';
import type { ProjectState, WorkbenchUiState } from '../../types';

export const state = readable as unknown as ProjectState & WorkbenchUiState;

/** The whole project as text, to compare two moments. */
export const captureSnapshot = (): string => JSON.stringify(serializeProjectDocument());
