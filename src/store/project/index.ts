// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// All that may change the project, and the ways to save it. Everybody else reads it through `store/state` and `projectStore`.
export { changeProject, type ChangeOptions, type ProjectChange } from './change';
export { UnknownBoardError } from './fit';
export { canRedoProject, canUndoProject, getHistoryDepth } from './history';
export {
  loadPreset, openProject, performRedo, performUndo, resetToNewDesign, startProject, switchProjectBoard, type OpenedProject
} from './replace';
export { buildProjectExportDocument, getProjectExportFilename, hasHardware, isEmptyProject, serializeProjectDocument } from './snapshot';
export * from './block-actions';
export * from './circuit-actions';
export * from './module-actions';
export { editModule } from './module-edit';
export * from './onboard-actions';
export * from './pin-actions';
export * from './settings-actions';
export * from './shield-actions';
